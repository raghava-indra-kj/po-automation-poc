"""Record customer emails in the caller's transaction and schedule their delivery jobs."""

from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from ...infra.database.models.documents import SourceDocument
from ...infra.database.models.emails import OutboundEmail
from ...infra.database.models.mail import MailMessage
from ...infra.database.models.orders import PORequest, PORequestItem
from ..line_checks.service import load_line_checks
from ..processing.contracts import Stage
from ..processing.service import ProcessingService
from ..resolutions.service import load_resolutions
from . import templates

EmailKind = Literal["RECEIVED", "DISCREPANCY", "ACCEPTED", "REJECTED"]

STAGE_FOR_KIND: dict[str, Stage] = {
    "RECEIVED": "EMAIL_RECEIVED",
    "DISCREPANCY": "EMAIL_DISCREPANCY",
    "ACCEPTED": "EMAIL_DECISION",
    "REJECTED": "EMAIL_DECISION",
}
KINDS_FOR_STAGE: dict[str, tuple[str, ...]] = {
    "EMAIL_RECEIVED": ("RECEIVED",),
    "EMAIL_DISCREPANCY": ("DISCREPANCY",),
    "EMAIL_DECISION": ("ACCEPTED", "REJECTED"),
}


class CustomerEmails:
    """Emails go only to POs received by email, as replies to the sender in their own conversation."""

    def __init__(self, processing: ProcessingService) -> None:
        self.processing = processing

    def _queue(self, session: Session, request: PORequest, kind: EmailKind, content: templates.EmailContent) -> None:
        if not request.sender_email:
            return  # Manual uploads and contact-page orders have no email to reply to.
        original = session.execute(
            select(MailMessage.id, MailMessage.internet_message_id)
            .join(SourceDocument, SourceDocument.mail_message_id == MailMessage.id)
            .where(SourceDocument.id == request.source_document_id)
        ).one_or_none()
        if original is None:
            return
        existing = session.scalar(
            select(OutboundEmail.id).where(OutboundEmail.request_id == request.id, OutboundEmail.kind == kind)
        )
        if existing is not None:
            return
        session.add(
            OutboundEmail(
                request_id=request.id,
                kind=kind,
                recipient=request.sender_email,
                subject=content.subject,
                body=content.body,
                html_body=content.html_body,
                in_reply_to=original.internet_message_id,
                status="PENDING",
            )
        )
        session.flush()
        self.processing.enqueue_in_session(session, STAGE_FOR_KIND[kind], source_document_id=request.source_document_id)

    def queue_received(self, session: Session, request: PORequest) -> None:
        self._queue(session, request, "RECEIVED", templates.received(request))

    def queue_discrepancy(self, session: Session, request: PORequest) -> None:
        """Sent once, after the first check, and only when lines were flagged."""
        items = list(session.scalars(select(PORequestItem).where(PORequestItem.request_id == request.id)))
        content = templates.discrepancy(request, load_line_checks(session, request.id), items)
        if content is not None:
            self._queue(session, request, "DISCREPANCY", content)

    def queue_decision(self, session: Session, request: PORequest) -> None:
        if request.status == "ACCEPTED":
            self._queue(
                session,
                request,
                "ACCEPTED",
                templates.accepted(
                    request,
                    load_resolutions(session, request.id),
                    list(session.scalars(select(PORequestItem).where(PORequestItem.request_id == request.id))),
                ),
            )
        elif request.status == "REJECTED":
            self._queue(session, request, "REJECTED", templates.rejected(request))
