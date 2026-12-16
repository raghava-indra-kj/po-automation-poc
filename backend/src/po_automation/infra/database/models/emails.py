"""Customer emails about a PO request: exactly what was sent, to whom, and whether it went out."""

from datetime import datetime

from sqlalchemy import CheckConstraint, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from ..base import ID_TYPE, UTC_DATETIME, Base, IdentifierMixin, TimestampsMixin

EMAIL_KINDS = ("RECEIVED", "DISCREPANCY", "ACCEPTED", "REJECTED")
EMAIL_STATUSES = ("PENDING", "SENT", "FAILED")


class OutboundEmail(IdentifierMixin, TimestampsMixin, Base):
    __tablename__ = "outbound_emails"
    __table_args__ = (
        # Each kind of email goes out at most once per request.
        UniqueConstraint("request_id", "kind", name="uq_oe_request_kind"),
        CheckConstraint("kind IN ('RECEIVED', 'DISCREPANCY', 'ACCEPTED', 'REJECTED')", name="oe_kind"),
        CheckConstraint("status IN ('PENDING', 'SENT', 'FAILED')", name="oe_status"),
        {"mysql_engine": "InnoDB"},
    )

    request_id: Mapped[int] = mapped_column(ID_TYPE, ForeignKey("po_requests.id", ondelete="CASCADE"), nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    recipient: Mapped[str] = mapped_column(String(320), nullable=False)
    subject: Mapped[str] = mapped_column(String(500), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    html_body: Mapped[str | None] = mapped_column(Text)
    # The customer's Message-ID this email replies to, and the Message-ID it went out with.
    in_reply_to: Mapped[str | None] = mapped_column(String(998))
    sent_message_id: Mapped[str | None] = mapped_column(String(998))
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="PENDING")
    error_message: Mapped[str | None] = mapped_column(Text)
    sent_at: Mapped[datetime | None] = mapped_column(UTC_DATETIME)
