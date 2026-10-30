"""Send recorded customer emails through Gmail as processing-job stages, with the queue's retries."""

import base64
from dataclasses import dataclass
from email.message import EmailMessage
from urllib.parse import quote

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from ...infra.database.models.documents import SourceDocument
from ...infra.database.models.emails import OutboundEmail
from ...infra.database.models.gmail import GmailMessage
from ...infra.database.models.orders import PORequest
from ...infra.database.models.processing import ProcessingJob
from ..gmail.client import GoogleGatewayError
from ..gmail.oauth import GmailOAuth
from ..processing.contracts import JobLease, ProcessingFailure, Stage, StageHandler, StageResult
from ..processing.service import utc_database_now
from .service import KINDS_FOR_STAGE


@dataclass(frozen=True, slots=True)
class SentEmail:
    email_id: int
    gmail_message_id: str | None
    gmail_thread_id: str | None


def _email_for(session: Session, source_document_id: int, stage: str) -> OutboundEmail | None:
    return session.scalar(
        select(OutboundEmail)
        .join(PORequest, PORequest.id == OutboundEmail.request_id)
        .where(PORequest.source_document_id == source_document_id, OutboundEmail.kind.in_(KINDS_FOR_STAGE[stage]))
    )


def _header(message: dict, name: str) -> str | None:
    payload = message.get("payload")
    headers = payload.get("headers", []) if isinstance(payload, dict) else []
    for header in headers if isinstance(headers, list) else []:
        if isinstance(header, dict) and str(header.get("name", "")).lower() == name.lower():
            value = header.get("value")
            return value if isinstance(value, str) and value.strip() else None
    return None


class EmailDelivery:
    def __init__(self, factory: sessionmaker[Session], oauth: GmailOAuth) -> None:
        self.factory = factory
        self.oauth = oauth

    def handlers(self) -> dict[Stage, StageHandler]:
        handler = StageHandler(
            execute=self.send,
            commit_success=self.commit_sent,
            on_failure=self.on_failure,
            on_retry=self.on_retry,
        )
        return {"EMAIL_RECEIVED": handler, "EMAIL_DISCREPANCY": handler, "EMAIL_DECISION": handler}

    def send(self, lease: JobLease) -> StageResult:
        if lease.source_document_id is None:
            raise ValueError("Email stages require a source document ID.")
        with self.factory() as session:
            email = _email_for(session, lease.source_document_id, lease.stage)
            if email is None:
                raise ProcessingFailure(
                    "email.not_found", "The customer email record no longer exists.", retryable=False
                )
            if email.status == "SENT":
                return StageResult(SentEmail(email.id, email.gmail_message_id, email.gmail_thread_id))
            source = session.execute(
                select(GmailMessage.connection_id, GmailMessage.gmail_message_id)
                .join(SourceDocument, SourceDocument.gmail_message_record_id == GmailMessage.id)
                .where(SourceDocument.id == lease.source_document_id)
            ).one_or_none()
            if source is None:
                raise ProcessingFailure(
                    "email.no_thread", "The original Gmail message for this request is missing.", retryable=False
                )
            account_id, original_id = source
            email_id, recipient, subject, body, thread_id = (
                email.id,
                email.recipient,
                email.subject,
                email.body,
                email.gmail_thread_id,
            )

        message = EmailMessage()
        message["To"] = recipient
        message["Subject"] = subject
        message.set_content(body)
        try:
            # Reply headers let the customer's mail program thread the reply under their own message.
            original = self.oauth.gmail_json(
                account_id,
                f"/messages/{quote(original_id, safe='')}",
                params={"format": "metadata", "metadataHeaders": "Message-ID"},
            )
            if reference := _header(original, "Message-ID"):
                message["In-Reply-To"] = reference
                message["References"] = reference
            raw = base64.urlsafe_b64encode(message.as_bytes()).decode("ascii")
            sent = self.oauth.gmail_send(account_id, raw, thread_id=thread_id)
        except GoogleGatewayError as exc:
            if exc.code == "gmail.insufficient_scope":
                # Connections made before replies existed lack the send permission.
                self.oauth.require_reauthorization(account_id)
            raise ProcessingFailure(
                exc.code, exc.message, retryable=exc.retryable, http_status=exc.http_status
            ) from exc
        sent_id = sent.get("id")
        sent_thread = sent.get("threadId")
        return StageResult(
            SentEmail(
                email_id,
                sent_id[:128] if isinstance(sent_id, str) else None,
                sent_thread[:128] if isinstance(sent_thread, str) else thread_id,
            )
        )

    @staticmethod
    def commit_sent(session: Session, _lease: JobLease, result: StageResult) -> None:
        if not isinstance(result.payload, SentEmail):
            raise ValueError("Unexpected email delivery result.")
        email = session.get(OutboundEmail, result.payload.email_id)
        if email is None or email.status == "SENT":
            return
        email.status = "SENT"
        email.gmail_message_id = result.payload.gmail_message_id
        email.gmail_thread_id = result.payload.gmail_thread_id
        email.error_message = None
        email.sent_at = utc_database_now()

    @staticmethod
    def on_failure(session: Session, job: ProcessingJob) -> None:
        """Only a terminal failure marks the email FAILED; automatic retries keep it PENDING."""
        if job.source_document_id is None or job.status != "FAILED":
            return
        email = _email_for(session, job.source_document_id, job.stage)
        if email is not None and email.status != "SENT":
            email.status = "FAILED"
            email.error_message = job.last_error_message

    @staticmethod
    def on_retry(session: Session, job: ProcessingJob) -> None:
        if job.source_document_id is None:
            return
        email = _email_for(session, job.source_document_id, job.stage)
        if email is not None and email.status == "FAILED":
            email.status = "PENDING"
            email.error_message = None
