"""Durable stage jobs and append-only execution attempt records."""

from datetime import datetime

from sqlalchemy import JSON, Boolean, CheckConstraint, ForeignKey, Index, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.mysql import LONGTEXT
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..base import ID_TYPE, UNSIGNED_INT, UNSIGNED_SMALLINT, UTC_DATETIME, Base, IdentifierMixin, TimestampsMixin
from .documents import SourceDocument
from .mail import MailMessage


class ProcessingJob(IdentifierMixin, TimestampsMixin, Base):
    __tablename__ = "processing_jobs"
    __table_args__ = (
        UniqueConstraint("mail_message_id", "stage", name="uq_pj_message_stage"),
        UniqueConstraint("source_document_id", "stage", name="uq_pj_document_stage"),
        Index("idx_pj_due", "status", "next_attempt_at"),
        CheckConstraint("status IN ('PENDING', 'RUNNING', 'RETRY_WAIT', 'SUCCEEDED', 'FAILED')", name="pj_status"),
        CheckConstraint(
            "(stage = 'FETCH_MESSAGE' AND mail_message_id IS NOT NULL AND source_document_id IS NULL) "
            "OR (stage IN ('DOWNLOAD', 'IDENTIFY', 'EXTRACT', 'EMAIL_RECEIVED', 'EMAIL_DISCREPANCY', 'EMAIL_DECISION') "
            "AND source_document_id IS NOT NULL AND mail_message_id IS NULL)",
            name="pj_stage_subject",
        ),
        CheckConstraint("max_attempts > 0", name="pj_max_attempts"),
        {"mysql_engine": "InnoDB"},
    )

    mail_message_id: Mapped[int | None] = mapped_column(ID_TYPE, ForeignKey("mail_messages.id", ondelete="CASCADE"))
    source_document_id: Mapped[int | None] = mapped_column(
        ID_TYPE, ForeignKey("source_documents.id", ondelete="CASCADE")
    )
    stage: Mapped[str] = mapped_column(String(24), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, server_default="PENDING")
    attempt_count: Mapped[int] = mapped_column(UNSIGNED_INT, nullable=False, server_default="0")
    max_attempts: Mapped[int] = mapped_column(UNSIGNED_SMALLINT, nullable=False, server_default="3")
    next_attempt_at: Mapped[datetime] = mapped_column(
        UTC_DATETIME, nullable=False, server_default=text("CURRENT_TIMESTAMP(6)")
    )
    lease_expires_at: Mapped[datetime | None] = mapped_column(UTC_DATETIME)
    last_error_code: Mapped[str | None] = mapped_column(String(100))
    last_error_message: Mapped[str | None] = mapped_column(Text)
    completed_at: Mapped[datetime | None] = mapped_column(UTC_DATETIME)

    mail_message: Mapped[MailMessage | None] = relationship(back_populates="processing_jobs")
    source_document: Mapped[SourceDocument | None] = relationship(back_populates="processing_jobs")
    attempts: Mapped[list[ProcessingAttempt]] = relationship(back_populates="job", passive_deletes=True)


class ProcessingAttempt(IdentifierMixin, Base):
    __tablename__ = "processing_attempts"
    __table_args__ = (
        UniqueConstraint("job_id", "attempt_number", name="uq_pa_job_attempt"),
        CheckConstraint("status IN ('RUNNING', 'SUCCEEDED', 'FAILED')", name="pa_status"),
        CheckConstraint("attempt_number > 0", name="pa_attempt_number"),
        {"mysql_engine": "InnoDB"},
    )

    job_id: Mapped[int] = mapped_column(ID_TYPE, ForeignKey("processing_jobs.id", ondelete="CASCADE"))
    attempt_number: Mapped[int] = mapped_column(UNSIGNED_INT, nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="RUNNING")
    started_at: Mapped[datetime] = mapped_column(
        UTC_DATETIME, nullable=False, server_default=text("CURRENT_TIMESTAMP(6)")
    )
    finished_at: Mapped[datetime | None] = mapped_column(UTC_DATETIME)
    error_code: Mapped[str | None] = mapped_column(String(100))
    error_message: Mapped[str | None] = mapped_column(Text)
    error_details: Mapped[dict[str, object] | None] = mapped_column(JSON)
    raw_ai_response: Mapped[str | None] = mapped_column(Text().with_variant(LONGTEXT(), "mysql"))
    is_retryable: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="0")
    http_status: Mapped[int | None] = mapped_column(UNSIGNED_SMALLINT)
    provider: Mapped[str | None] = mapped_column(String(64))
    model: Mapped[str | None] = mapped_column(String(128))
    provider_request_id: Mapped[str | None] = mapped_column(String(255))
    duration_ms: Mapped[int | None] = mapped_column(UNSIGNED_INT)

    job: Mapped[ProcessingJob] = relationship(back_populates="attempts")
