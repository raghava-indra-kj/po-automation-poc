"""Receive and send email through one IMAP/SMTP mailbox instead of a connected Gmail account.

Drops the Gmail connection, sync and message tables and every Gmail column. Incoming emails are
tracked by mailbox, folder and IMAP UID; replies record the Message-ID they answer and went out with.
"""

import sqlalchemy as sa
from sqlalchemy.dialects import mysql

from alembic import op

revision = "0019_mailbox"
down_revision = "0018_line_tax_totals"
branch_labels = None
depends_on = None

ID = sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql")
DATETIME = sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql")
UNSIGNED_INT = mysql.INTEGER(unsigned=True)

SOURCE_REFERENCE = (
    "(source = 'EMAIL' AND mail_message_id IS NOT NULL AND mail_part_key IS NOT NULL) "
    "OR (source IN ('UPLOAD', 'CONTACT_FORM') AND mail_message_id IS NULL AND mail_part_key IS NULL)"
)
STAGE_SUBJECT = (
    "(stage = 'FETCH_MESSAGE' AND mail_message_id IS NOT NULL AND source_document_id IS NULL) "
    "OR (stage IN ('DOWNLOAD', 'IDENTIFY', 'EXTRACT', 'EMAIL_RECEIVED', 'EMAIL_DISCREPANCY', 'EMAIL_DECISION') "
    "AND source_document_id IS NOT NULL AND mail_message_id IS NULL)"
)


def _timestamps() -> list[sa.Column]:
    return [
        sa.Column(
            "updated_at",
            DATETIME,
            server_default=sa.text("CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
        sa.Column("created_at", DATETIME, server_default=sa.text("CURRENT_TIMESTAMP(6)"), nullable=False),
    ]


def upgrade() -> None:
    # Detach documents and jobs from the Gmail tables before dropping them.
    op.drop_constraint(op.f("ck_source_documents_sd_source_reference"), "source_documents", type_="check")
    op.drop_constraint(op.f("ck_source_documents_sd_source"), "source_documents", type_="check")
    op.drop_constraint(
        op.f("fk_source_documents_gmail_message_record_id_gmail_messages"), "source_documents", type_="foreignkey"
    )
    op.drop_constraint("uq_sd_gmail_part", "source_documents", type_="unique")
    for column in ("gmail_message_record_id", "gmail_part_key", "gmail_attachment_id"):
        op.drop_column("source_documents", column)

    op.drop_constraint(op.f("ck_processing_jobs_pj_stage_subject"), "processing_jobs", type_="check")
    op.drop_constraint(
        op.f("fk_processing_jobs_gmail_message_record_id_gmail_messages"), "processing_jobs", type_="foreignkey"
    )
    op.drop_constraint("uq_pj_message_stage", "processing_jobs", type_="unique")
    op.drop_column("processing_jobs", "gmail_message_record_id")

    op.drop_column("outbound_emails", "gmail_thread_id")
    op.drop_column("outbound_emails", "gmail_message_id")

    op.drop_table("gmail_messages")
    op.drop_table("gmail_sync_runs")
    op.drop_table("gmail_connections")

    op.create_table(
        "mail_sync_runs",
        sa.Column("mailbox", sa.String(length=320), nullable=False),
        sa.Column("folder", sa.String(length=255), nullable=False),
        sa.Column("status", sa.String(length=24), server_default="RUNNING", nullable=False),
        sa.Column("messages_discovered", UNSIGNED_INT, server_default="0", nullable=False),
        sa.Column("new_messages", UNSIGNED_INT, server_default="0", nullable=False),
        sa.Column("error_code", sa.String(length=100), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("started_at", DATETIME, server_default=sa.text("CURRENT_TIMESTAMP(6)"), nullable=False),
        sa.Column("finished_at", DATETIME, nullable=True),
        sa.Column("id", ID, autoincrement=True, nullable=False),
        sa.CheckConstraint("status IN ('RUNNING', 'SUCCEEDED', 'FAILED')", name=op.f("ck_mail_sync_runs_msr_status")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_mail_sync_runs")),
        mysql_engine="InnoDB",
    )
    op.create_table(
        "mail_messages",
        sa.Column("first_seen_sync_run_id", ID, nullable=False),
        sa.Column("mailbox", sa.String(length=320), nullable=False),
        sa.Column("folder", sa.String(length=255), nullable=False),
        sa.Column("uid_validity", UNSIGNED_INT, nullable=False),
        sa.Column("uid", UNSIGNED_INT, nullable=False),
        sa.Column("internet_message_id", sa.String(length=998), nullable=True),
        sa.Column("references", sa.Text(), nullable=True),
        sa.Column("received_at", DATETIME, nullable=True),
        sa.Column("fetched_at", DATETIME, nullable=True),
        sa.Column("id", ID, autoincrement=True, nullable=False),
        *_timestamps(),
        sa.ForeignKeyConstraint(
            ["first_seen_sync_run_id"],
            ["mail_sync_runs.id"],
            name=op.f("fk_mail_messages_first_seen_sync_run_id_mail_sync_runs"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_mail_messages")),
        sa.UniqueConstraint("mailbox", "folder", "uid_validity", "uid", name="uq_mm_message"),
        mysql_engine="InnoDB",
    )
    op.create_index("idx_mm_first_run", "mail_messages", ["first_seen_sync_run_id"], unique=False)

    op.add_column("source_documents", sa.Column("mail_message_id", ID, nullable=True))
    op.add_column(
        "source_documents", sa.Column("mail_part_key", sa.String(length=255, collation="utf8mb4_bin"), nullable=True)
    )
    op.create_unique_constraint("uq_sd_mail_part", "source_documents", ["mail_message_id", "mail_part_key"])
    op.create_foreign_key(
        op.f("fk_source_documents_mail_message_id_mail_messages"),
        "source_documents",
        "mail_messages",
        ["mail_message_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_check_constraint(
        op.f("ck_source_documents_sd_source"), "source_documents", "source IN ('EMAIL', 'UPLOAD', 'CONTACT_FORM')"
    )
    op.create_check_constraint(op.f("ck_source_documents_sd_source_reference"), "source_documents", SOURCE_REFERENCE)

    op.add_column("processing_jobs", sa.Column("mail_message_id", ID, nullable=True))
    op.create_unique_constraint("uq_pj_message_stage", "processing_jobs", ["mail_message_id", "stage"])
    op.create_foreign_key(
        op.f("fk_processing_jobs_mail_message_id_mail_messages"),
        "processing_jobs",
        "mail_messages",
        ["mail_message_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_check_constraint(op.f("ck_processing_jobs_pj_stage_subject"), "processing_jobs", STAGE_SUBJECT)

    op.add_column("outbound_emails", sa.Column("in_reply_to", sa.String(length=998), nullable=True))
    op.add_column("outbound_emails", sa.Column("sent_message_id", sa.String(length=998), nullable=True))


def downgrade() -> None:
    raise NotImplementedError("This application has no data to preserve; recreate the database instead.")
