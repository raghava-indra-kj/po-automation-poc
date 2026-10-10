"""Gmail FETCH_MESSAGE and DOWNLOAD handlers, preceding the shared PO AI pipeline."""

import base64
import binascii
from dataclasses import dataclass
from datetime import UTC, datetime
from email.utils import parseaddr
from io import BytesIO
from typing import Any
from urllib.parse import quote

from fastapi import UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from ...api.errors import ApiException
from ...infra.database.models.documents import SourceDocument
from ...infra.database.models.gmail import GmailMessage
from ..documents.contracts import MIME_TYPES, StoredDocument
from ..documents.storage import LocalDocumentStorage, _filename_and_kind
from ..processing.contracts import JobLease, ProcessingFailure, Stage, StageHandler, StageResult
from ..processing.service import ProcessingService, utc_database_now
from .client import GoogleGatewayError
from .oauth import GmailOAuth


@dataclass(frozen=True)
class AttachmentPart:
    key: str
    filename: str
    mime_type: str
    attachment_id: str | None


@dataclass(frozen=True)
class FetchedMessage:
    thread_id: str | None
    received_at: datetime | None
    sender_email: str | None
    subject: str | None
    attachments: tuple[AttachmentPart, ...]


def _gmail_error(exc: GoogleGatewayError) -> ProcessingFailure:
    return ProcessingFailure(exc.code, exc.message, retryable=exc.retryable, http_status=exc.http_status)


def _parts(payload: dict[str, Any]) -> list[tuple[str, dict[str, Any]]]:
    """Return MIME leaves with stable part keys, even when Gmail omits partId."""
    result: list[tuple[str, dict[str, Any]]] = []

    def walk(part: dict[str, Any], location: str, depth: int) -> None:
        if depth > 20 or len(result) > 1000:
            raise ProcessingFailure("gmail.invalid_mime", "Gmail message has too many MIME parts.", retryable=False)
        children = part.get("parts", [])
        if children is not None and not isinstance(children, list):
            raise ProcessingFailure("gmail.invalid_mime", "Gmail message MIME structure is invalid.", retryable=False)
        if isinstance(part.get("filename"), str) and part["filename"]:
            key = part.get("partId")
            if not isinstance(key, str) or not key:
                key = location
            if len(key) > 255:
                raise ProcessingFailure("gmail.invalid_mime", "Gmail attachment part ID is invalid.", retryable=False)
            result.append((key, part))
        for index, child in enumerate(children or []):
            if not isinstance(child, dict):
                raise ProcessingFailure(
                    "gmail.invalid_mime", "Gmail message MIME structure is invalid.", retryable=False
                )
            walk(child, f"{location}.{index}", depth + 1)

    walk(payload, "root", 0)
    return result


class GmailProcessingPipeline:
    def __init__(
        self,
        factory: sessionmaker[Session],
        oauth: GmailOAuth,
        storage: LocalDocumentStorage,
        processing: ProcessingService,
    ) -> None:
        self.factory, self.oauth = factory, oauth
        self.storage, self.processing = storage, processing

    def handlers(self) -> dict[Stage, StageHandler]:
        return {
            "FETCH_MESSAGE": StageHandler(self.fetch_message, commit_success=self.commit_message),
            "DOWNLOAD": StageHandler(
                self.download,
                commit_success=self.commit_download,
                discard_result=self.discard_download,
            ),
        }

    def fetch_message(self, lease: JobLease) -> StageResult:
        if lease.gmail_message_record_id is None:
            raise ValueError("FETCH_MESSAGE requires a message")
        with self.factory() as session:
            message = session.get(GmailMessage, lease.gmail_message_record_id)
            if message is None:
                raise ProcessingFailure(
                    "gmail.message_not_found", "Tracked Gmail message no longer exists.", retryable=False
                )
            account_id, external_id = message.connection_id, message.gmail_message_id
        try:
            payload = self.oauth.gmail_json(
                account_id, f"/messages/{quote(external_id, safe='')}", params={"format": "full"}
            )
        except GoogleGatewayError as exc:
            raise _gmail_error(exc) from exc
        if payload.get("id") != external_id or not isinstance(payload.get("payload"), dict):
            raise ProcessingFailure("gmail.invalid_message", "Gmail returned an invalid message.", retryable=True)
        headers = payload["payload"].get("headers", [])
        values: dict[str, str] = {}
        if isinstance(headers, list):
            for header in headers:
                if (
                    isinstance(header, dict)
                    and isinstance(header.get("name"), str)
                    and isinstance(header.get("value"), str)
                ):
                    name = header["name"].lower()
                    if name in ("from", "subject") and name not in values:
                        values[name] = header["value"]
        sender = parseaddr(values.get("from", ""))[1][:320] or None
        subject = values.get("subject", "")[:500] or None
        received = None
        if isinstance(payload.get("internalDate"), str):
            try:
                received = datetime.fromtimestamp(int(payload["internalDate"]) / 1000, UTC).replace(tzinfo=None)
            except (ValueError, OverflowError, OSError) as exc:
                raise ProcessingFailure(
                    "gmail.invalid_message", "Gmail message date is invalid.", retryable=True
                ) from exc
        parts: list[AttachmentPart] = []
        for part_key, part in _parts(payload["payload"]):
            try:
                filename, kind = _filename_and_kind(part["filename"])
            except ApiException:
                continue  # Unsupported format: tracked by the message ID, not a business Request.
            body = part.get("body", {})
            if not isinstance(body, dict):
                body = {}
            external_attachment_id = body.get("attachmentId")
            if not isinstance(external_attachment_id, str) or not external_attachment_id:
                external_attachment_id = None  # Inline body.data is fetched again at DOWNLOAD.
            if external_attachment_id is not None and len(external_attachment_id) > 512:
                raise ProcessingFailure("gmail.invalid_mime", "Gmail attachment ID is invalid.", retryable=False)
            parts.append(AttachmentPart(part_key, filename, MIME_TYPES[kind], external_attachment_id))
        thread = payload.get("threadId")
        return StageResult(
            payload=FetchedMessage(
                thread_id=thread[:128] if isinstance(thread, str) else None,
                received_at=received,
                sender_email=sender,
                subject=subject,
                attachments=tuple(parts),
            )
        )

    def commit_message(self, session: Session, lease: JobLease, result: StageResult) -> None:
        if lease.gmail_message_record_id is None or not isinstance(result.payload, FetchedMessage):
            raise ValueError("Invalid Gmail message processing result")
        message = session.get(GmailMessage, lease.gmail_message_record_id)
        if message is None:
            raise RuntimeError("Message deleted before FETCH_MESSAGE commit")
        message.gmail_thread_id = result.payload.thread_id
        message.received_at = result.payload.received_at
        message.fetched_at = utc_database_now()
        for attachment in result.payload.attachments:
            existing = session.scalar(
                select(SourceDocument).where(
                    SourceDocument.gmail_message_record_id == message.id,
                    SourceDocument.gmail_part_key == attachment.key,
                )
            )
            if existing is None:
                existing = SourceDocument(
                    source="GMAIL",
                    gmail_message_record_id=message.id,
                    gmail_part_key=attachment.key,
                    gmail_attachment_id=attachment.attachment_id,
                    original_filename=attachment.filename,
                    mime_type=attachment.mime_type,
                    sender_email=result.payload.sender_email,
                    email_subject=result.payload.subject,
                    received_at=result.payload.received_at or utc_database_now(),
                    classification=None,
                )
                session.add(existing)
                session.flush()
            self.processing.enqueue_in_session(session, "DOWNLOAD", source_document_id=existing.id)

    @staticmethod
    def _decode_data(encoded: object, max_bytes: int) -> bytes:
        if not isinstance(encoded, str) or not encoded or len(encoded) > (max_bytes + 2) // 3 * 4 + 10:
            raise ProcessingFailure(
                "gmail.invalid_attachment_data", "Gmail attachment content is missing or too large.", retryable=False
            )
        try:
            binary = base64.b64decode(
                encoded.translate(str.maketrans("-_", "+/")) + "=" * (-len(encoded) % 4), validate=True
            )
        except (ValueError, binascii.Error) as exc:
            raise ProcessingFailure(
                "gmail.invalid_attachment_data", "Gmail attachment content is invalid.", retryable=False
            ) from exc
        if not binary or len(binary) > max_bytes:
            raise ProcessingFailure(
                "gmail.invalid_attachment_data", "Gmail attachment content is empty or too large.", retryable=False
            )
        return binary

    def download(self, lease: JobLease) -> StageResult:
        if lease.source_document_id is None:
            raise ValueError("DOWNLOAD requires a document")
        with self.factory() as session:
            document = session.get(SourceDocument, lease.source_document_id)
            if document is None or document.gmail_message is None:
                raise ProcessingFailure("gmail.document_not_found", "Gmail document no longer exists.", retryable=False)
            if document.storage_key:
                return StageResult(payload=None)  # Already committed by an earlier attempt.
            message = document.gmail_message
            account_id, message_id = message.connection_id, message.gmail_message_id
            filename, part_key = document.original_filename, document.gmail_part_key
            attachment_id = document.gmail_attachment_id
        if not filename or not part_key:
            raise ProcessingFailure(
                "gmail.invalid_attachment", "Gmail document metadata is incomplete.", retryable=False
            )
        try:
            if attachment_id:
                data = self.oauth.gmail_json(
                    account_id, f"/messages/{quote(message_id, safe='')}/attachments/{quote(attachment_id, safe='')}"
                ).get("data")
            else:
                message_payload = self.oauth.gmail_json(
                    account_id,
                    f"/messages/{quote(message_id, safe='')}",
                    params={"format": "full"},
                ).get("payload")
                if not isinstance(message_payload, dict):
                    raise ProcessingFailure(
                        "gmail.invalid_message", "Gmail returned invalid MIME content.", retryable=True
                    )
                match = next((part for key, part in _parts(message_payload) if key == part_key), None)
                if match is None:
                    raise ProcessingFailure(
                        "gmail.part_missing", "The Gmail attachment could not be located.", retryable=False
                    )
                body = match.get("body")
                data = body.get("data") if isinstance(body, dict) else None
        except GoogleGatewayError as exc:
            raise _gmail_error(exc) from exc
        binary = self._decode_data(data, self.storage.max_upload_bytes)
        try:
            saved = self.storage.save(UploadFile(file=BytesIO(binary), filename=filename))
        except ApiException as exc:
            raise ProcessingFailure(
                "gmail.invalid_document", "Gmail attachment is not a supported valid document.", retryable=False
            ) from exc
        except OSError as exc:
            raise ProcessingFailure(
                "gmail.storage_unavailable", "Document storage is temporarily unavailable.", retryable=True
            ) from exc
        return StageResult(payload=saved)

    def commit_download(self, session: Session, lease: JobLease, result: StageResult) -> None:
        if lease.source_document_id is None:
            raise ValueError("DOWNLOAD requires a document")
        document = session.get(SourceDocument, lease.source_document_id)
        if document is None:
            raise RuntimeError("Gmail document disappeared before download commit")
        if isinstance(result.payload, StoredDocument):
            document.storage_key = result.payload.storage_key
            document.file_size_bytes = result.payload.file_size_bytes
            document.file_sha256 = result.payload.file_sha256
            document.mime_type = result.payload.mime_type
        if not document.storage_key:
            raise RuntimeError("Download did not produce a stored source file")
        self.processing.enqueue_in_session(session, "IDENTIFY", source_document_id=document.id)

    def discard_download(self, result: StageResult) -> None:
        if isinstance(result.payload, StoredDocument):
            self.storage.delete(result.payload.storage_key)
