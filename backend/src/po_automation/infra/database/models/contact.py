"""One immutable, versioned contact snapshot for each uploaded contact-page document."""

from datetime import datetime

from sqlalchemy import JSON, ForeignKey, Index, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from ..base import ID_TYPE, UNSIGNED_INT, UTC_DATETIME, Base, IdentifierMixin


class ContactSubmission(IdentifierMixin, Base):
    __tablename__ = "contact_submissions"
    __table_args__ = (
        UniqueConstraint("source_document_id", name="uq_cs_document"),
        UniqueConstraint("idempotency_key", name="uq_cs_idempotency"),
        {"mysql_engine": "InnoDB"},
    )
    source_document_id: Mapped[int] = mapped_column(ID_TYPE, ForeignKey("source_documents.id", ondelete="CASCADE"))
    idempotency_key: Mapped[str] = mapped_column(String(36, collation="ascii_bin"), nullable=False)
    payload_sha256: Mapped[str] = mapped_column(String(64, collation="ascii_bin"), nullable=False)
    form_version: Mapped[str] = mapped_column(String(32), nullable=False)
    privacy_version: Mapped[str] = mapped_column(String(32), nullable=False)
    acknowledged_at: Mapped[datetime] = mapped_column(UTC_DATETIME, nullable=False)
    submitted_at: Mapped[datetime] = mapped_column(UTC_DATETIME, nullable=False)
    payload: Mapped[dict] = mapped_column(JSON, nullable=False)


class ContactSubmissionLimit(IdentifierMixin, Base):
    __tablename__ = "contact_submission_limits"
    __table_args__ = (
        UniqueConstraint("client_key", "window_start", name="uq_csl_window"),
        Index("idx_csl_window", "window_start"),
        {"mysql_engine": "InnoDB"},
    )
    client_key: Mapped[str] = mapped_column(String(64, collation="ascii_bin"), nullable=False)
    window_start: Mapped[datetime] = mapped_column(UTC_DATETIME, nullable=False)
    request_count: Mapped[int] = mapped_column(UNSIGNED_INT, nullable=False)
