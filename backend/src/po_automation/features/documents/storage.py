"""Bounded streaming upload storage with opaque keys and strict path validation."""

import hashlib
import os
import re
from pathlib import Path, PurePosixPath
from tempfile import NamedTemporaryFile
from typing import cast
from uuid import uuid4
from zipfile import ZipFile

from fastapi import UploadFile
from pypdf import PdfReader

from ...api.errors import ApiException
from .contracts import MIME_TYPES, DocumentKind, StoredDocument

UPLOAD_CHUNK_SIZE = 256 * 1024
MAX_OOXML_ENTRIES = 2_000
MAX_OOXML_UNCOMPRESSED_BYTES = 64 * 1024 * 1024
MAX_OOXML_COMPRESSION_RATIO = 1000
_SAFE_FILENAME_CHARS = re.compile(r"[\x00-\x1f\x7f]")


def _upload_error(status: int, code: str, detail: str) -> ApiException:
    title = {413: "Payload too large", 415: "Unsupported media type", 422: "Invalid document"}[status]
    return ApiException(status, title, detail, code)


def _filename_and_kind(raw_name: str | None) -> tuple[str, DocumentKind]:
    if not raw_name:
        raise _upload_error(422, "documents.invalid_filename", "The uploaded document must have a filename.")

    # Browsers can submit Windows or POSIX paths, neither of which may control a storage path.
    name = _SAFE_FILENAME_CHARS.sub("", raw_name.replace("\\", "/").split("/")[-1]).strip()
    if not name or name in (".", ".."):
        raise _upload_error(422, "documents.invalid_filename", "The uploaded document has an invalid filename.")
    suffix = Path(name).suffix.lower().lstrip(".")
    if suffix not in MIME_TYPES:
        raise _upload_error(415, "documents.unsupported_type", "Choose a PDF, Word (.docx), or Excel (.xlsx) file.")
    # The storage key never uses the filename; truncate only its display representation.
    name = name[-255:]
    return name, cast(DocumentKind, suffix)


def _validate_office_package(path: Path, kind: DocumentKind) -> None:
    required = "word/document.xml" if kind == "docx" else "xl/workbook.xml"
    try:
        with ZipFile(path) as archive:
            entries = archive.infolist()
            if not entries or len(entries) > MAX_OOXML_ENTRIES:
                raise ValueError("Invalid archive entry count")
            names = {entry.filename for entry in entries}
            if "[Content_Types].xml" not in names or required not in names:
                raise ValueError("Not a valid Office document of the expected type")
            total_uncompressed = 0
            for entry in entries:
                if entry.flag_bits & 0x01:
                    raise ValueError("Encrypted Office documents are not supported")
                total_uncompressed += entry.file_size
                if total_uncompressed > MAX_OOXML_UNCOMPRESSED_BYTES:
                    raise ValueError("Uncompressed Office content exceeds size limit")
                if entry.file_size > MAX_OOXML_COMPRESSION_RATIO * max(entry.compress_size, 1):
                    raise ValueError("Office archive compression ratio is excessive")
            # Validate archive integrity, not merely the ZIP central directory.
            bad_member = archive.testzip()
            if bad_member is not None:
                raise ValueError("Office archive contains corrupt data")
    except Exception as exc:
        # ZIP/XML parser exceptions are untrusted input, never public diagnostics.
        raise _upload_error(
            422, "documents.invalid_file", "The Office document is invalid or cannot be opened."
        ) from exc


def validate_stored_file(path: Path, kind: DocumentKind) -> None:
    """Verify magic bytes and package contents rather than trusting HTTP MIME types."""
    with path.open("rb") as stream:
        magic = stream.read(8)
    if kind == "pdf":
        if not magic.startswith(b"%PDF-"):
            raise _upload_error(422, "documents.invalid_file", "The PDF document has an invalid file signature.")
        try:
            with path.open("rb") as stream:
                reader = PdfReader(stream, strict=False)
                if reader.is_encrypted:
                    raise _upload_error(422, "documents.encrypted", "Password-protected PDFs are not supported.")
                if not 0 < len(reader.pages) <= 100:
                    raise ValueError("PDF page count outside supported range")
        except ApiException:
            raise
        except Exception as exc:
            raise _upload_error(
                422, "documents.invalid_file", "The PDF document is invalid or cannot be opened."
            ) from exc
    elif magic[:4] != b"PK\x03\x04":
        raise _upload_error(422, "documents.invalid_file", "The Office document has an invalid file signature.")
    else:
        _validate_office_package(path, kind)


class LocalDocumentStorage:
    """Persistent local files; keys are relative opaque identifiers, never client paths."""

    def __init__(self, root: Path, *, max_upload_bytes: int) -> None:
        if max_upload_bytes < 1:
            raise ValueError("max_upload_bytes must be positive")
        self.root = root.resolve()
        self.max_upload_bytes = max_upload_bytes

    def path_for(self, storage_key: str) -> Path:
        """Reject traversal, absolute paths and symlinks escaping the storage root."""
        if not storage_key or "\\" in storage_key or "\x00" in storage_key:
            raise ValueError("Invalid storage key")
        key = PurePosixPath(storage_key)
        if key.is_absolute() or any(part in {".", ".."} for part in storage_key.split("/")):
            raise ValueError("Invalid storage key")
        path = (self.root / Path(*key.parts)).resolve()
        if not path.is_relative_to(self.root) or path == self.root:
            raise ValueError("Invalid storage key")
        return path

    def delete(self, storage_key: str) -> None:
        self.path_for(storage_key).unlink(missing_ok=True)

    def save(self, upload: UploadFile) -> StoredDocument:
        """Stream an upload with a hard byte cap; delete partial/invalid files."""
        original_filename, kind = _filename_and_kind(upload.filename)
        self.root.mkdir(parents=True, exist_ok=True)
        key = f"uploads/{uuid4().hex}.{kind}"
        destination = self.path_for(key)
        destination.parent.mkdir(parents=True, exist_ok=True)

        total = 0
        checksum = hashlib.sha256()
        temporary: Path | None = None
        try:
            with NamedTemporaryFile(
                mode="wb", prefix=".upload-", suffix=".part", dir=destination.parent, delete=False
            ) as output:
                temporary = Path(output.name)
                upload.file.seek(0)
                while chunk := upload.file.read(UPLOAD_CHUNK_SIZE):
                    total += len(chunk)
                    if total > self.max_upload_bytes:
                        raise _upload_error(
                            413, "documents.too_large", "The uploaded document exceeds the configured size limit."
                        )
                    output.write(chunk)
                    checksum.update(chunk)

            if total == 0:
                raise _upload_error(422, "documents.empty_file", "The uploaded document is empty.")
            validate_stored_file(temporary, kind)
            os.replace(temporary, destination)
            return StoredDocument(
                storage_key=key,
                original_filename=original_filename,
                mime_type=MIME_TYPES[kind],
                kind=kind,
                file_size_bytes=total,
                file_sha256=checksum.hexdigest(),
            )
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)
