"""Transport-independent document ingestion results and safe reading failures."""

from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from ..processing.contracts import ProcessingFailure

DocumentKind = Literal["pdf", "docx", "xlsx"]

MIME_TYPES: dict[str, str] = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}


class DocumentReadFailure(ProcessingFailure):
    """Non-sensitive parsing failure; compatible with later IDENTIFY stage handlers."""

    def __init__(self, code: str, message: str, *, retryable: bool = False) -> None:
        super().__init__(code, message, retryable=retryable)


@dataclass(frozen=True, slots=True)
class DocumentText:
    """Readable text with basic location markers for AI classification/extraction."""

    text: str
    kind: DocumentKind
    section_count: int


@dataclass(frozen=True, slots=True)
class StoredDocument:
    """Metadata returned after an uploaded file is safely written to disk."""

    storage_key: str
    original_filename: str
    mime_type: str
    kind: DocumentKind
    file_size_bytes: int
    file_sha256: str


@dataclass(frozen=True, slots=True)
class IngestedDocument:
    document_id: int
    identification_job_id: int
    job_status: str
    received_at: datetime


@dataclass(frozen=True, slots=True)
class DocumentProcessingStatus:
    document_id: int
    source: str
    original_filename: str | None
    mime_type: str | None
    classification: str | None
    identification_job_id: int | None
    status: str
    attempt_count: int
    last_error_code: str | None
    last_error_message: str | None
    request_id: int | None
    request_reference: str | None
    received_at: datetime
    extraction_job_id: int | None = None
    extraction_status: str | None = None
    request_status: str | None = None
    download_job_id: int | None = None
    download_status: str | None = None
