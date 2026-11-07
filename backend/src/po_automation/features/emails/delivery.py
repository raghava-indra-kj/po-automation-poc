"""Send recorded customer emails over SMTP as processing-job stages, with the queue's retries."""

import logging
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from ...infra.database.models.documents import SourceDocument
from ...infra.database.models.emails import OutboundEmail
from ...infra.database.models.mail import MailMessage
from ...infra.database.models.orders import PORequest
from ...infra.database.models.processing import ProcessingJob
from ..mail.client import Mailbox, MailGatewayError
from ..processing.contracts import JobLease, ProcessingFailure, Stage, StageHandler, StageResult
from ..processing.service import utc_database_now
from .service import KINDS_FOR_STAGE

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class SentEmail:
    email_id: int
    message_id: str | None


def _email_for(session: Session, source_document_id: int, stage: str) -> OutboundEmail | None:
    return session.scalar(
        select(OutboundEmail)
        .join(PORequest, PORequest.id == OutboundEmail.request_id)
        .where(PORequest.source_document_id == source_document_id, OutboundEmail.kind.in_(KINDS_FOR_STAGE[stage]))
    )


class EmailDelivery:
    def __init__(self, factory: sessionmaker[Session], mailbox: Mailbox, *, address: str, from_name: str) -> None:
        self.factory = factory
        self.mailbox = mailbox
        self.address = address
        self.from_name = from_name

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
                return StageResult(SentEmail(email.id, email.sent_message_id))
            references = session.scalar(
                select(MailMessage.references)
                .join(SourceDocument, SourceDocument.mail_message_id == MailMessage.id)
                .where(SourceDocument.id == lease.source_document_id)
            )
            email_id, recipient, subject, body, html_body, in_reply_to = (
                email.id,
                email.recipient,
                email.subject,
                email.body,
                email.html_body,
                email.in_reply_to,
            )

        message = EmailMessage()
        message["From"] = formataddr((self.from_name, self.address))
        message["To"] = recipient
        message["Subject"] = subject
        message["Date"] = formatdate(localtime=True)
        message_id = make_msgid(domain=self.address.rpartition("@")[2] or None)
        message["Message-ID"] = message_id
        if in_reply_to:
            # Reply headers keep the email in the customer's own conversation.
            message["In-Reply-To"] = in_reply_to
            message["References"] = " ".join(part for part in (references, in_reply_to) if part)
        message.set_content(body)
        if html_body:
            message.add_alternative(html_body, subtype="html")
        try:
            self.mailbox.send(message)
        except MailGatewayError as exc:
            raise ProcessingFailure(exc.code, exc.message, retryable=exc.retryable) from exc
        try:
            self.mailbox.save_sent(message)
        except MailGatewayError as exc:
            # The customer already has the email; a missing Sent copy must not send it twice.
            logger.warning("Sent email was not saved to the Sent folder.", extra={"error_code": exc.code})
        return StageResult(SentEmail(email_id, message_id))

    @staticmethod
    def commit_sent(session: Session, _lease: JobLease, result: StageResult) -> None:
        if not isinstance(result.payload, SentEmail):
            raise ValueError("Unexpected email delivery result.")
        email = session.get(OutboundEmail, result.payload.email_id)
        if email is None or email.status == "SENT":
            return
        email.status = "SENT"
        email.sent_message_id = result.payload.message_id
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
