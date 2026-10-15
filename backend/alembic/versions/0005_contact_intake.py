"""Contact-page intake with the current, minimal contact fields."""

import sqlalchemy as sa
from sqlalchemy.dialects import mysql

from alembic import op

revision = "0005_contact_intake"
down_revision = "0004_random_request_references"
branch_labels = None
depends_on = None

SOURCE_REFERENCE = "(source = 'GMAIL' AND gmail_message_record_id IS NOT NULL AND gmail_part_key IS NOT NULL) OR (source IN ('UPLOAD', 'CONTACT_FORM') AND gmail_message_record_id IS NULL AND gmail_part_key IS NULL AND gmail_attachment_id IS NULL)"


def upgrade():
    op.create_table(
        "contact_submission_limits",
        sa.Column(
            "id",
            sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"),
            primary_key=True,
            autoincrement=True,
        ),
        sa.Column("client_key", sa.String(64, collation="ascii_bin"), nullable=False),
        sa.Column("window_start", sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"), nullable=False),
        sa.Column("request_count", mysql.INTEGER(unsigned=True), nullable=False),
        sa.UniqueConstraint("client_key", "window_start", name="uq_csl_window"),
        mysql_engine="InnoDB",
    )
    op.create_index("idx_csl_window", "contact_submission_limits", ["window_start"])
    op.drop_constraint(op.f("ck_source_documents_sd_source"), "source_documents", type_="check")
    op.drop_constraint(op.f("ck_source_documents_sd_source_reference"), "source_documents", type_="check")
    op.create_check_constraint(
        op.f("ck_source_documents_sd_source"), "source_documents", "source IN ('GMAIL', 'UPLOAD', 'CONTACT_FORM')"
    )
    op.create_check_constraint(op.f("ck_source_documents_sd_source_reference"), "source_documents", SOURCE_REFERENCE)
    op.create_table(
        "contact_submissions",
        sa.Column(
            "id",
            sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"),
            primary_key=True,
            autoincrement=True,
        ),
        sa.Column(
            "source_document_id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), nullable=False
        ),
        sa.Column("idempotency_key", sa.String(36, collation="ascii_bin"), nullable=False),
        sa.Column("payload_sha256", sa.String(64, collation="ascii_bin"), nullable=False),
        sa.Column("first_name", sa.String(100), nullable=False),
        sa.Column("last_name", sa.String(100), nullable=False),
        sa.Column("email", sa.String(320), nullable=False),
        sa.Column("phone", sa.String(32), nullable=False),
        sa.Column("company_name", sa.String(255), nullable=False),
        sa.Column("message", sa.Text(), nullable=True),
        sa.Column("submitted_at", sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"), nullable=False),
        sa.ForeignKeyConstraint(
            ["source_document_id"],
            ["source_documents.id"],
            ondelete="CASCADE",
            name=op.f("fk_contact_submissions_source_document_id_source_documents"),
        ),
        sa.UniqueConstraint("source_document_id", name="uq_cs_document"),
        sa.UniqueConstraint("idempotency_key", name="uq_cs_idempotency"),
        mysql_engine="InnoDB",
    )


def downgrade():
    if op.get_bind().scalar(sa.text("SELECT COUNT(*) FROM source_documents WHERE source = 'CONTACT_FORM'")):
        raise RuntimeError("Contact submissions exist. Retain this migration when reverting the application build.")
    op.drop_table("contact_submissions")
    op.drop_table("contact_submission_limits")
    op.drop_constraint(op.f("ck_source_documents_sd_source"), "source_documents", type_="check")
    op.drop_constraint(op.f("ck_source_documents_sd_source_reference"), "source_documents", type_="check")
    op.create_check_constraint(
        op.f("ck_source_documents_sd_source"), "source_documents", "source IN ('GMAIL', 'UPLOAD')"
    )
    op.create_check_constraint(
        op.f("ck_source_documents_sd_source_reference"),
        "source_documents",
        SOURCE_REFERENCE.replace("source IN ('UPLOAD', 'CONTACT_FORM')", "source = 'UPLOAD'"),
    )
