"""Unified source documents for manual uploads and Gmail attachments."""

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, UniqueConstraint
from sqlalchemy.dialects import mysql
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..base import ID_TYPE, UNSIGNED_BIGINT, UTC_DATETIME, Base, IdentifierMixin, TimestampsMixin
from .gmail import GmailMessage

if TYPE_CHECKING:
    from .orders import PORequest
    from .processing import ProcessingJob


class SourceDocument(IdentifierMixin, TimestampsMixin, Base):
    __tablename__ = "source_documents"
    __table_args__ = (
        UniqueConstraint("gmail_message_record_id", "gmail_part_key", name="uq_sd_gmail_part"),
        Index("idx_sd_classification", "classification"),
        Index("idx_sd_source_received", "source", "received_at"),
        CheckConstraint("source IN ('GMAIL', 'UPLOAD', 'CONTACT_FORM')", name="sd_source"),
        CheckConstraint("classification IS NULL OR classification IN ('PO', 'NOT_PO')", name="sd_classification"),
        CheckConstraint(
            "(source = 'GMAIL' AND gmail_message_record_id IS NOT NULL AND gmail_part_key IS NOT NULL) "
            "OR (source IN ('UPLOAD', 'CONTACT_FORM') AND gmail_message_record_id IS NULL "
            "AND gmail_part_key IS NULL AND gmail_attachment_id IS NULL)",
            name="sd_source_reference",
        ),
        CheckConstraint("file_size_bytes IS NULL OR file_size_bytes > 0", name="sd_file_size"),
        {"mysql_engine": "InnoDB"},
    )

    source: Mapped[str] = mapped_column(String(16), nullable=False)
    gmail_message_record_id: Mapped[int | None] = mapped_column(
        ID_TYPE, ForeignKey("gmail_messages.id", ondelete="CASCADE")
    )
    gmail_part_key: Mapped[str | None] = mapped_column(String(255, collation="utf8mb4_bin"))
    gmail_attachment_id: Mapped[str | None] = mapped_column(String(512, collation="utf8mb4_bin"))
    original_filename: Mapped[str | None] = mapped_column(String(255))
    sender_email: Mapped[str | None] = mapped_column(String(320))
    email_subject: Mapped[str | None] = mapped_column(String(500))
    mime_type: Mapped[str | None] = mapped_column(String(150))
    file_size_bytes: Mapped[int | None] = mapped_column(UNSIGNED_BIGINT)
    storage_key: Mapped[str | None] = mapped_column(String(512))
    file_sha256: Mapped[str | None] = mapped_column(mysql.CHAR(64, charset="ascii", collation="ascii_bin"))
    classification: Mapped[str | None] = mapped_column(String(8))
    received_at: Mapped[datetime] = mapped_column(UTC_DATETIME, nullable=False)

    gmail_message: Mapped[GmailMessage | None] = relationship(back_populates="documents")
    processing_jobs: Mapped[list[ProcessingJob]] = relationship(back_populates="source_document", passive_deletes=True)
    request: Mapped[PORequest | None] = relationship(back_populates="source_document", uselist=False)
