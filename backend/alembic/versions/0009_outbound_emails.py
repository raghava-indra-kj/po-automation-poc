"""Customer emails per PO request, sent through three new processing-job stages."""

import sqlalchemy as sa
from sqlalchemy.dialects import mysql

from alembic import op

revision = "0009_outbound_emails"
down_revision = "0008_po_line_resolutions"
branch_labels = None
depends_on = None

ID = sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql")
DATETIME = sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql")
STAGE_SUBJECT = (
    "(stage = 'FETCH_MESSAGE' AND gmail_message_record_id IS NOT NULL AND source_document_id IS NULL) "
    "OR (stage IN ({stages}) AND source_document_id IS NOT NULL AND gmail_message_record_id IS NULL)"
)
DOCUMENT_STAGES = "'DOWNLOAD', 'IDENTIFY', 'EXTRACT'"
EMAIL_STAGES = "'EMAIL_RECEIVED', 'EMAIL_DISCREPANCY', 'EMAIL_DECISION'"


def _stage_subject(stages: str) -> None:
    op.drop_constraint(op.f("ck_processing_jobs_pj_stage_subject"), "processing_jobs", type_="check")
    op.create_check_constraint(
        op.f("ck_processing_jobs_pj_stage_subject"), "processing_jobs", STAGE_SUBJECT.format(stages=stages)
    )


def upgrade():
    op.create_table(
        "outbound_emails",
        sa.Column("id", ID, autoincrement=True, nullable=False),
        sa.Column("request_id", ID, nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("recipient", sa.String(length=320), nullable=False),
        sa.Column("subject", sa.String(length=500), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("gmail_thread_id", sa.String(length=128, collation="utf8mb4_bin"), nullable=True),
        sa.Column("gmail_message_id", sa.String(length=128, collation="utf8mb4_bin"), nullable=True),
        sa.Column("status", sa.String(length=16), server_default="PENDING", nullable=False),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("sent_at", DATETIME, nullable=True),
        sa.Column(
            "updated_at",
            DATETIME,
            server_default=sa.text("CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
        sa.Column("created_at", DATETIME, server_default=sa.text("CURRENT_TIMESTAMP(6)"), nullable=False),
        sa.CheckConstraint(
            "kind IN ('RECEIVED', 'DISCREPANCY', 'ACCEPTED', 'REJECTED')", name=op.f("ck_outbound_emails_oe_kind")
        ),
        sa.CheckConstraint("status IN ('PENDING', 'SENT', 'FAILED')", name=op.f("ck_outbound_emails_oe_status")),
        sa.ForeignKeyConstraint(
            ["request_id"],
            ["po_requests.id"],
            name=op.f("fk_outbound_emails_request_id_po_requests"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_outbound_emails")),
        sa.UniqueConstraint("request_id", "kind", name="uq_oe_request_kind"),
        mysql_engine="InnoDB",
    )
    _stage_subject(f"{DOCUMENT_STAGES}, {EMAIL_STAGES}")


def downgrade():
    if op.get_bind().scalar(sa.text(f"SELECT COUNT(*) FROM processing_jobs WHERE stage IN ({EMAIL_STAGES})")):
        raise RuntimeError("Customer email jobs exist. Retain this migration when reverting the application build.")
    _stage_subject(DOCUMENT_STAGES)
    op.drop_table("outbound_emails")
