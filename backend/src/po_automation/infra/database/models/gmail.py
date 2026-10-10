"""Gmail authorization, sync-run history and discovered message identities."""

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, Text, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..base import ID_TYPE, UNSIGNED_INT, UNSIGNED_SMALLINT, UTC_DATETIME, Base, IdentifierMixin, TimestampsMixin

if TYPE_CHECKING:
    from .documents import SourceDocument
    from .processing import ProcessingJob


class GmailConnection(IdentifierMixin, TimestampsMixin, Base):
    __tablename__ = "gmail_connections"
    __table_args__ = (
        UniqueConstraint("google_account_id", name="uq_gc_account"),
        CheckConstraint("status IN ('CONNECTED', 'DISCONNECTED', 'REAUTH_REQUIRED')", name="gc_status"),
        {"mysql_engine": "InnoDB"},
    )

    google_account_id: Mapped[str] = mapped_column(String(255, collation="utf8mb4_bin"), nullable=False)
    email: Mapped[str] = mapped_column(String(320), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, server_default="CONNECTED")
    access_token_encrypted: Mapped[str | None] = mapped_column(Text)
    refresh_token_encrypted: Mapped[str | None] = mapped_column(Text)
    token_expires_at: Mapped[datetime | None] = mapped_column(UTC_DATETIME)
    last_synced_at: Mapped[datetime | None] = mapped_column(UTC_DATETIME)

    sync_runs: Mapped[list[GmailSyncRun]] = relationship(back_populates="connection", passive_deletes=True)
    messages: Mapped[list[GmailMessage]] = relationship(back_populates="connection", passive_deletes=True)


class GmailSyncRun(IdentifierMixin, Base):
    __tablename__ = "gmail_sync_runs"
    __table_args__ = (
        Index("idx_gsr_connection_started", "connection_id", "started_at"),
        CheckConstraint("status IN ('RUNNING', 'SUCCEEDED', 'PARTIAL', 'FAILED')", name="gsr_status"),
        {"mysql_engine": "InnoDB"},
    )

    connection_id: Mapped[int] = mapped_column(ID_TYPE, ForeignKey("gmail_connections.id", ondelete="RESTRICT"))
    gmail_query: Mapped[str] = mapped_column(String(1024), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, server_default="RUNNING")
    pages_fetched: Mapped[int] = mapped_column(UNSIGNED_INT, nullable=False, server_default="0")
    messages_discovered: Mapped[int] = mapped_column(UNSIGNED_INT, nullable=False, server_default="0")
    new_messages: Mapped[int] = mapped_column(UNSIGNED_INT, nullable=False, server_default="0")
    error_code: Mapped[str | None] = mapped_column(String(100))
    error_message: Mapped[str | None] = mapped_column(Text)
    next_page_token: Mapped[str | None] = mapped_column(String(2048, collation="utf8mb4_bin"))
    http_status: Mapped[int | None] = mapped_column(UNSIGNED_SMALLINT)
    started_at: Mapped[datetime] = mapped_column(
        UTC_DATETIME, nullable=False, server_default=text("CURRENT_TIMESTAMP(6)")
    )
    finished_at: Mapped[datetime | None] = mapped_column(UTC_DATETIME)

    connection: Mapped[GmailConnection] = relationship(back_populates="sync_runs")
    first_seen_messages: Mapped[list[GmailMessage]] = relationship(
        back_populates="first_seen_sync_run", passive_deletes=True
    )


class GmailMessage(IdentifierMixin, TimestampsMixin, Base):
    __tablename__ = "gmail_messages"
    __table_args__ = (
        UniqueConstraint("connection_id", "gmail_message_id", name="uq_gm_message"),
        Index("idx_gm_first_run", "first_seen_sync_run_id"),
        {"mysql_engine": "InnoDB"},
    )

    connection_id: Mapped[int] = mapped_column(ID_TYPE, ForeignKey("gmail_connections.id", ondelete="RESTRICT"))
    first_seen_sync_run_id: Mapped[int] = mapped_column(ID_TYPE, ForeignKey("gmail_sync_runs.id", ondelete="RESTRICT"))
    gmail_message_id: Mapped[str] = mapped_column(String(128, collation="utf8mb4_bin"), nullable=False)
    gmail_thread_id: Mapped[str | None] = mapped_column(String(128, collation="utf8mb4_bin"))
    received_at: Mapped[datetime | None] = mapped_column(UTC_DATETIME)
    fetched_at: Mapped[datetime | None] = mapped_column(UTC_DATETIME)

    connection: Mapped[GmailConnection] = relationship(back_populates="messages")
    first_seen_sync_run: Mapped[GmailSyncRun] = relationship(back_populates="first_seen_messages")
    documents: Mapped[list[SourceDocument]] = relationship(back_populates="gmail_message", passive_deletes=True)
    processing_jobs: Mapped[list[ProcessingJob]] = relationship(back_populates="gmail_message", passive_deletes=True)
