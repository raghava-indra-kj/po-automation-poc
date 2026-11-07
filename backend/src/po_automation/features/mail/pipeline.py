"""FETCH_MESSAGE and DOWNLOAD for emails, ahead of the shared purchase order AI pipeline."""

import logging
from dataclasses import dataclass
from datetime import UTC, datetime
from email import message_from_bytes, policy
from email.message import EmailMessage, Message
from email.utils import parseaddr, parsedate_to_datetime
from io import BytesIO

from fastapi import UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from ...api.errors import ApiException
from ...infra.database.models.documents import SourceDocument
from ...infra.database.models.mail import MailMessage
from ..documents.contracts import MIME_TYPES, StoredDocument
from ..documents.storage import LocalDocumentStorage, _filename_and_kind
from ..processing.contracts import JobLease, ProcessingFailure, Stage, StageHandler, StageResult
from ..processing.service import ProcessingService, utc_database_now
from .client import Mailbox, MailGatewayError

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class AttachmentPart:
    key: str
    filename: str
    mime_type: str


@dataclass(frozen=True)
class FetchedMessage:
    internet_message_id: str | None
    references: str | None
    received_at: datetime | None
    sender_email: str | None
    subject: str | None
    attachments: tuple[AttachmentPart, ...]


def _failure(exc: MailGatewayError) -> ProcessingFailure:
    return ProcessingFailure(exc.code, exc.message, retryable=exc.retryable)


def _parse(raw: bytes) -> EmailMessage:
    parsed = message_from_bytes(raw, policy=policy.default)
    assert isinstance(parsed, EmailMessage)
    return parsed


def _parts(message: Message) -> list[tuple[str, Message]]:
    """Attachments with a stable key: their position in the email's MIME tree."""
    found: list[tuple[str, Message]] = []
    for index, part in enumerate(message.walk()):
        if index > 1000:
            raise ProcessingFailure("mail.invalid_mime", "The email has too many parts.", retryable=False)
        if part.is_multipart():
            continue
        if part.get_filename():
            found.append((str(index), part))
    return found


def _header(message: Message, name: str, limit: int) -> str | None:
    value = message.get(name)
    if value is None:
        return None
    text = " ".join(str(value).split())
    return text[:limit] or None


class MailProcessingPipeline:
    def __init__(
        self,
        factory: sessionmaker[Session],
        mailbox: Mailbox,
        storage: LocalDocumentStorage,
        processing: ProcessingService,
        *,
        address: str,
    ) -> None:
        self.factory, self.mailbox = factory, mailbox
        self.storage, self.processing = storage, processing
        self.address = address.strip().lower()

    def handlers(self) -> dict[Stage, StageHandler]:
        return {
            "FETCH_MESSAGE": StageHandler(self.fetch_message, commit_success=self.commit_message),
            "DOWNLOAD": StageHandler(
                self.download,
                commit_success=self.commit_download,
                discard_result=self.discard_download,
            ),
        }

    def _raw(self, mail_message_id: int) -> bytes:
        with self.factory() as session:
            message = session.get(MailMessage, mail_message_id)
            if message is None:
                raise ProcessingFailure(
                    "mail.message_not_found", "The tracked email no longer exists.", retryable=False
                )
            uid_validity, uid = message.uid_validity, message.uid
        try:
            return self.mailbox.fetch(uid_validity, uid)
        except MailGatewayError as exc:
            raise _failure(exc) from exc

    def fetch_message(self, lease: JobLease) -> StageResult:
        if lease.mail_message_id is None:
            raise ValueError("FETCH_MESSAGE requires an email")
        email = _parse(self._raw(lease.mail_message_id))
        sender = parseaddr(str(email.get("From", "")))[1][:320] or None
        received = None
        if email.get("Date"):
            try:
                received = parsedate_to_datetime(str(email["Date"])).astimezone(UTC).replace(tzinfo=None)
            except TypeError, ValueError:
                received = None
        attachments: list[AttachmentPart] = []
        # Our own emails are never orders, even if one reaches the watched folder.
        if not sender or sender.lower() != self.address:
            for key, part in _parts(email):
                try:
                    filename, kind = _filename_and_kind(part.get_filename() or "")
                except ApiException:
                    continue  # Unsupported format: tracked by the email, not a business Request.
                attachments.append(AttachmentPart(key, filename, MIME_TYPES[kind]))
        with self.factory() as session:
            message = session.get(MailMessage, lease.mail_message_id)
            position = (message.uid_validity, message.uid) if message is not None else None
        if position is not None:
            try:
                # Mark it read so the mailbox shows what the app has taken; a failure here changes nothing else.
                self.mailbox.mark_seen(*position)
            except MailGatewayError as exc:
                logger.warning("Could not mark the email as read.", extra={"error_code": exc.code})
        return StageResult(
            payload=FetchedMessage(
                internet_message_id=_header(email, "Message-ID", 998),
                references=_header(email, "References", 10000),
                received_at=received,
                sender_email=sender,
                subject=_header(email, "Subject", 500),
                attachments=tuple(attachments),
            )
        )

    def commit_message(self, session: Session, lease: JobLease, result: StageResult) -> None:
        if lease.mail_message_id is None or not isinstance(result.payload, FetchedMessage):
            raise ValueError("Invalid email processing result")
        message = session.get(MailMessage, lease.mail_message_id)
        if message is None:
            raise RuntimeError("Email deleted before FETCH_MESSAGE commit")
        fetched = result.payload
        message.internet_message_id = fetched.internet_message_id
        message.references = fetched.references
        message.received_at = fetched.received_at
        message.fetched_at = utc_database_now()
        for attachment in fetched.attachments:
            document = session.scalar(
                select(SourceDocument).where(
                    SourceDocument.mail_message_id == message.id,
                    SourceDocument.mail_part_key == attachment.key,
                )
            )
            if document is None:
                document = SourceDocument(
                    source="EMAIL",
                    mail_message_id=message.id,
                    mail_part_key=attachment.key,
                    original_filename=attachment.filename,
                    mime_type=attachment.mime_type,
                    sender_email=fetched.sender_email,
                    email_subject=fetched.subject,
                    received_at=fetched.received_at or utc_database_now(),
                    classification=None,
                )
                session.add(document)
                session.flush()
            self.processing.enqueue_in_session(session, "DOWNLOAD", source_document_id=document.id)

    def download(self, lease: JobLease) -> StageResult:
        if lease.source_document_id is None:
            raise ValueError("DOWNLOAD requires a document")
        with self.factory() as session:
            document = session.get(SourceDocument, lease.source_document_id)
            if document is None or document.mail_message_id is None:
                raise ProcessingFailure(
                    "mail.document_not_found", "The email document no longer exists.", retryable=False
                )
            if document.storage_key:
                return StageResult(payload=None)  # Already committed by an earlier attempt.
            mail_message_id, filename, part_key = (
                document.mail_message_id,
                document.original_filename,
                document.mail_part_key,
            )
        if not filename or not part_key:
            raise ProcessingFailure(
                "mail.invalid_attachment", "The email document details are incomplete.", retryable=False
            )
        email = _parse(self._raw(mail_message_id))
        part = next((found for key, found in _parts(email) if key == part_key), None)
        if part is None:
            raise ProcessingFailure("mail.part_missing", "The email attachment could not be found.", retryable=False)
        data = part.get_payload(decode=True)
        if not isinstance(data, bytes) or not data or len(data) > self.storage.max_upload_bytes:
            raise ProcessingFailure(
                "mail.invalid_attachment_data", "The email attachment is empty or too large.", retryable=False
            )
        try:
            saved = self.storage.save(UploadFile(file=BytesIO(data), filename=filename))
        except ApiException as exc:
            raise ProcessingFailure(
                "mail.invalid_document", "The email attachment is not a supported, valid document.", retryable=False
            ) from exc
        except OSError as exc:
            raise ProcessingFailure(
                "mail.storage_unavailable", "Document storage is temporarily unavailable.", retryable=True
            ) from exc
        return StageResult(payload=saved)

    def commit_download(self, session: Session, lease: JobLease, result: StageResult) -> None:
        if lease.source_document_id is None:
            raise ValueError("DOWNLOAD requires a document")
        document = session.get(SourceDocument, lease.source_document_id)
        if document is None:
            raise RuntimeError("Email document disappeared before download commit")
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
