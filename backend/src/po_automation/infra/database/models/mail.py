"""Mailbox sync history and the incoming emails discovered in the configured IMAP folder."""

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, Text, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..base import ID_TYPE, UNSIGNED_INT, UTC_DATETIME, Base, IdentifierMixin, TimestampsMixin

if TYPE_CHECKING:
    from .documents import SourceDocument
    from .processing import ProcessingJob


class MailSyncRun(IdentifierMixin, Base):
    __tablename__ = "mail_sync_runs"
    __table_args__ = (
        CheckConstraint("status IN ('RUNNING', 'SUCCEEDED', 'FAILED')", name="msr_status"),
        {"mysql_engine": "InnoDB"},
    )

    mailbox: Mapped[str] = mapped_column(String(320), nullable=False)
    folder: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, server_default="RUNNING")
    messages_discovered: Mapped[int] = mapped_column(UNSIGNED_INT, nullable=False, server_default="0")
    new_messages: Mapped[int] = mapped_column(UNSIGNED_INT, nullable=False, server_default="0")
    error_code: Mapped[str | None] = mapped_column(String(100))
    error_message: Mapped[str | None] = mapped_column(Text)
    started_at: Mapped[datetime] = mapped_column(
        UTC_DATETIME, nullable=False, server_default=text("CURRENT_TIMESTAMP(6)")
    )
    finished_at: Mapped[datetime | None] = mapped_column(UTC_DATETIME)

    first_seen_messages: Mapped[list[MailMessage]] = relationship(
        back_populates="first_seen_sync_run", passive_deletes=True
    )


class MailMessage(IdentifierMixin, TimestampsMixin, Base):
    """One email in the watched folder, identified by the server's folder version and message number."""

    __tablename__ = "mail_messages"
    __table_args__ = (
        UniqueConstraint("mailbox", "folder", "uid_validity", "uid", name="uq_mm_message"),
        Index("idx_mm_first_run", "first_seen_sync_run_id"),
        {"mysql_engine": "InnoDB"},
    )

    first_seen_sync_run_id: Mapped[int] = mapped_column(ID_TYPE, ForeignKey("mail_sync_runs.id", ondelete="RESTRICT"))
    mailbox: Mapped[str] = mapped_column(String(320), nullable=False)
    folder: Mapped[str] = mapped_column(String(255), nullable=False)
    uid_validity: Mapped[int] = mapped_column(UNSIGNED_INT, nullable=False)
    uid: Mapped[int] = mapped_column(UNSIGNED_INT, nullable=False)
    # The sender's Message-ID and References: replies point at them so they stay in the same conversation.
    internet_message_id: Mapped[str | None] = mapped_column(String(998))
    references: Mapped[str | None] = mapped_column(Text)
    received_at: Mapped[datetime | None] = mapped_column(UTC_DATETIME)
    fetched_at: Mapped[datetime | None] = mapped_column(UTC_DATETIME)

    first_seen_sync_run: Mapped[MailSyncRun] = relationship(back_populates="first_seen_messages")
    documents: Mapped[list[SourceDocument]] = relationship(back_populates="mail_message", passive_deletes=True)
    processing_jobs: Mapped[list[ProcessingJob]] = relationship(back_populates="mail_message", passive_deletes=True)
