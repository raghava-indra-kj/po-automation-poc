"""Initial schema for source tracking, processing attempts, and PO records.

Revision ID: 0001_initial_schema
Revises:
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import mysql

from alembic import op

revision: str = "0001_initial_schema"
down_revision: str | None = None
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "gmail_connections",
        sa.Column("google_account_id", sa.String(length=255, collation="utf8mb4_bin"), nullable=False),
        sa.Column("email", sa.String(length=320), nullable=False),
        sa.Column("status", sa.String(length=24), server_default="CONNECTED", nullable=False),
        sa.Column("access_token_encrypted", sa.Text(), nullable=True),
        sa.Column("refresh_token_encrypted", sa.Text(), nullable=True),
        sa.Column("token_expires_at", sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"), nullable=True),
        sa.Column("last_synced_at", sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"), nullable=True),
        sa.Column(
            "id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), autoincrement=True, nullable=False
        ),
        sa.Column(
            "updated_at",
            sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"),
            server_default=sa.text("CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"),
            server_default=sa.text("CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "status IN ('CONNECTED', 'DISCONNECTED', 'REAUTH_REQUIRED')", name=op.f("ck_gmail_connections_gc_status")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_gmail_connections")),
        sa.UniqueConstraint("google_account_id", name="uq_gc_account"),
        mysql_engine="InnoDB",
    )
    op.create_table(
        "gmail_sync_runs",
        sa.Column("connection_id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), nullable=False),
        sa.Column("gmail_query", sa.String(length=1024), nullable=False),
        sa.Column("status", sa.String(length=24), server_default="RUNNING", nullable=False),
        sa.Column("pages_fetched", mysql.INTEGER(unsigned=True), server_default="0", nullable=False),
        sa.Column("messages_discovered", mysql.INTEGER(unsigned=True), server_default="0", nullable=False),
        sa.Column("new_messages", mysql.INTEGER(unsigned=True), server_default="0", nullable=False),
        sa.Column("error_code", sa.String(length=100), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("http_status", mysql.SMALLINT(unsigned=True), nullable=True),
        sa.Column(
            "started_at",
            sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"),
            server_default=sa.text("CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
        sa.Column("finished_at", sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"), nullable=True),
        sa.Column(
            "id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), autoincrement=True, nullable=False
        ),
        sa.CheckConstraint(
            "status IN ('RUNNING', 'SUCCEEDED', 'PARTIAL', 'FAILED')", name=op.f("ck_gmail_sync_runs_gsr_status")
        ),
        sa.ForeignKeyConstraint(
            ["connection_id"],
            ["gmail_connections.id"],
            name=op.f("fk_gmail_sync_runs_connection_id_gmail_connections"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_gmail_sync_runs")),
        mysql_engine="InnoDB",
    )
    op.create_index("idx_gsr_connection_started", "gmail_sync_runs", ["connection_id", "started_at"], unique=False)
    op.create_table(
        "gmail_messages",
        sa.Column("connection_id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), nullable=False),
        sa.Column(
            "first_seen_sync_run_id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), nullable=False
        ),
        sa.Column("gmail_message_id", sa.String(length=128, collation="utf8mb4_bin"), nullable=False),
        sa.Column("gmail_thread_id", sa.String(length=128, collation="utf8mb4_bin"), nullable=True),
        sa.Column("received_at", sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"), nullable=True),
        sa.Column("fetched_at", sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"), nullable=True),
        sa.Column(
            "id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), autoincrement=True, nullable=False
        ),
        sa.Column(
            "updated_at",
            sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"),
            server_default=sa.text("CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"),
            server_default=sa.text("CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["connection_id"],
            ["gmail_connections.id"],
            name=op.f("fk_gmail_messages_connection_id_gmail_connections"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["first_seen_sync_run_id"],
            ["gmail_sync_runs.id"],
            name=op.f("fk_gmail_messages_first_seen_sync_run_id_gmail_sync_runs"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_gmail_messages")),
        sa.UniqueConstraint("connection_id", "gmail_message_id", name="uq_gm_message"),
        mysql_engine="InnoDB",
    )
    op.create_index("idx_gm_first_run", "gmail_messages", ["first_seen_sync_run_id"], unique=False)
    op.create_table(
        "source_documents",
        sa.Column("source", sa.String(length=16), nullable=False),
        sa.Column(
            "gmail_message_record_id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), nullable=True
        ),
        sa.Column("gmail_part_key", sa.String(length=255, collation="utf8mb4_bin"), nullable=True),
        sa.Column("gmail_attachment_id", sa.String(length=512, collation="utf8mb4_bin"), nullable=True),
        sa.Column("original_filename", sa.String(length=255), nullable=True),
        sa.Column("mime_type", sa.String(length=150), nullable=True),
        sa.Column("file_size_bytes", mysql.BIGINT(unsigned=True), nullable=True),
        sa.Column("storage_key", sa.String(length=512), nullable=True),
        sa.Column("file_sha256", mysql.CHAR(charset="ascii", collation="ascii_bin", length=64), nullable=True),
        sa.Column("classification", sa.String(length=8), nullable=True),
        sa.Column("received_at", sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"), nullable=False),
        sa.Column(
            "id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), autoincrement=True, nullable=False
        ),
        sa.Column(
            "updated_at",
            sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"),
            server_default=sa.text("CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"),
            server_default=sa.text("CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "(source = 'GMAIL' AND gmail_message_record_id IS NOT NULL AND gmail_part_key IS NOT NULL) OR (source = 'UPLOAD' AND gmail_message_record_id IS NULL AND gmail_part_key IS NULL AND gmail_attachment_id IS NULL)",
            name=op.f("ck_source_documents_sd_source_reference"),
        ),
        sa.CheckConstraint(
            "classification IS NULL OR classification IN ('PO', 'NOT_PO')",
            name=op.f("ck_source_documents_sd_classification"),
        ),
        sa.CheckConstraint("source IN ('GMAIL', 'UPLOAD')", name=op.f("ck_source_documents_sd_source")),
        sa.CheckConstraint(
            "file_size_bytes IS NULL OR file_size_bytes > 0", name=op.f("ck_source_documents_sd_file_size")
        ),
        sa.ForeignKeyConstraint(
            ["gmail_message_record_id"],
            ["gmail_messages.id"],
            name=op.f("fk_source_documents_gmail_message_record_id_gmail_messages"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_source_documents")),
        sa.UniqueConstraint("gmail_message_record_id", "gmail_part_key", name="uq_sd_gmail_part"),
        mysql_engine="InnoDB",
    )
    op.create_index("idx_sd_classification", "source_documents", ["classification"], unique=False)
    op.create_index("idx_sd_source_received", "source_documents", ["source", "received_at"], unique=False)
    op.create_table(
        "po_requests",
        sa.Column(
            "source_document_id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), nullable=False
        ),
        sa.Column("status", sa.String(length=24), server_default="PROCESSING", nullable=False),
        sa.Column("sender_email", sa.String(length=320), nullable=True),
        sa.Column("email_subject", sa.String(length=500), nullable=True),
        sa.Column("extraction_warnings", sa.JSON(), nullable=True),
        sa.Column("rejection_reason", sa.Text(), nullable=True),
        sa.Column("reviewed_at", sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"), nullable=True),
        sa.Column(
            "id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), autoincrement=True, nullable=False
        ),
        sa.Column("po_number", sa.String(length=100), nullable=True),
        sa.Column("po_date", sa.Date(), nullable=True),
        sa.Column("currency", sa.CHAR(length=3), nullable=True),
        sa.Column("buyer_name", sa.String(length=255), nullable=True),
        sa.Column("buyer_address", sa.Text(), nullable=True),
        sa.Column("buyer_gstin", sa.String(length=20), nullable=True),
        sa.Column("supplier_name", sa.String(length=255), nullable=True),
        sa.Column("supplier_address", sa.Text(), nullable=True),
        sa.Column("supplier_gstin", sa.String(length=20), nullable=True),
        sa.Column("bill_to_name", sa.String(length=255), nullable=True),
        sa.Column("bill_to_address", sa.Text(), nullable=True),
        sa.Column("ship_to_name", sa.String(length=255), nullable=True),
        sa.Column("ship_to_address", sa.Text(), nullable=True),
        sa.Column("subtotal", mysql.DECIMAL(precision=18, scale=2), nullable=True),
        sa.Column("discount_amount", mysql.DECIMAL(precision=18, scale=2), nullable=True),
        sa.Column("tax_rate", mysql.DECIMAL(precision=7, scale=4), nullable=True),
        sa.Column("tax_amount", mysql.DECIMAL(precision=18, scale=2), nullable=True),
        sa.Column("grand_total", mysql.DECIMAL(precision=18, scale=2), nullable=True),
        sa.Column("requested_delivery_date", sa.Date(), nullable=True),
        sa.Column("delivery_instructions", sa.Text(), nullable=True),
        sa.Column("payment_terms", sa.Text(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "updated_at",
            sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"),
            server_default=sa.text("CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"),
            server_default=sa.text("CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "status IN ('PROCESSING', 'PENDING_REVIEW', 'ACCEPTED', 'REJECTED', 'FAILED')",
            name=op.f("ck_po_requests_pr_status"),
        ),
        sa.ForeignKeyConstraint(
            ["source_document_id"],
            ["source_documents.id"],
            name=op.f("fk_po_requests_source_document_id_source_documents"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_po_requests")),
        sa.UniqueConstraint("source_document_id", name="uq_pr_source_document"),
        mysql_engine="InnoDB",
    )
    op.create_index("idx_pr_po_number", "po_requests", ["po_number"], unique=False)
    op.create_index("idx_pr_status_created", "po_requests", ["status", "created_at"], unique=False)
    op.create_table(
        "processing_jobs",
        sa.Column(
            "gmail_message_record_id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), nullable=True
        ),
        sa.Column(
            "source_document_id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), nullable=True
        ),
        sa.Column("stage", sa.String(length=24), nullable=False),
        sa.Column("status", sa.String(length=24), server_default="PENDING", nullable=False),
        sa.Column("attempt_count", mysql.INTEGER(unsigned=True), server_default="0", nullable=False),
        sa.Column("max_attempts", mysql.SMALLINT(unsigned=True), server_default="3", nullable=False),
        sa.Column(
            "next_attempt_at",
            sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"),
            server_default=sa.text("CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
        sa.Column("lease_expires_at", sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"), nullable=True),
        sa.Column("last_error_code", sa.String(length=100), nullable=True),
        sa.Column("last_error_message", sa.Text(), nullable=True),
        sa.Column("completed_at", sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"), nullable=True),
        sa.Column(
            "id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), autoincrement=True, nullable=False
        ),
        sa.Column(
            "updated_at",
            sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"),
            server_default=sa.text("CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"),
            server_default=sa.text("CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "(stage = 'FETCH_MESSAGE' AND gmail_message_record_id IS NOT NULL AND source_document_id IS NULL) OR (stage IN ('DOWNLOAD', 'IDENTIFY', 'EXTRACT') AND source_document_id IS NOT NULL AND gmail_message_record_id IS NULL)",
            name=op.f("ck_processing_jobs_pj_stage_subject"),
        ),
        sa.CheckConstraint(
            "status IN ('PENDING', 'RUNNING', 'RETRY_WAIT', 'SUCCEEDED', 'FAILED')",
            name=op.f("ck_processing_jobs_pj_status"),
        ),
        sa.CheckConstraint("max_attempts > 0", name=op.f("ck_processing_jobs_pj_max_attempts")),
        sa.ForeignKeyConstraint(
            ["gmail_message_record_id"],
            ["gmail_messages.id"],
            name=op.f("fk_processing_jobs_gmail_message_record_id_gmail_messages"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["source_document_id"],
            ["source_documents.id"],
            name=op.f("fk_processing_jobs_source_document_id_source_documents"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_processing_jobs")),
        sa.UniqueConstraint("gmail_message_record_id", "stage", name="uq_pj_message_stage"),
        sa.UniqueConstraint("source_document_id", "stage", name="uq_pj_document_stage"),
        mysql_engine="InnoDB",
    )
    op.create_index("idx_pj_due", "processing_jobs", ["status", "next_attempt_at"], unique=False)
    op.create_table(
        "po_request_items",
        sa.Column("request_id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), nullable=False),
        sa.Column(
            "id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), autoincrement=True, nullable=False
        ),
        sa.Column("line_number", mysql.INTEGER(unsigned=True), nullable=False),
        sa.Column("product_code", sa.String(length=100), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("hsn_code", sa.String(length=20), nullable=True),
        sa.Column("quantity", mysql.DECIMAL(precision=18, scale=3), nullable=True),
        sa.Column("uom", sa.String(length=40), nullable=True),
        sa.Column("pack_size", sa.String(length=100), nullable=True),
        sa.Column("unit_price", mysql.DECIMAL(precision=18, scale=4), nullable=True),
        sa.Column("tax_rate", mysql.DECIMAL(precision=7, scale=4), nullable=True),
        sa.Column("line_amount", mysql.DECIMAL(precision=18, scale=2), nullable=True),
        sa.CheckConstraint("line_number > 0", name=op.f("ck_po_request_items_pri_line")),
        sa.ForeignKeyConstraint(
            ["request_id"],
            ["po_requests.id"],
            name=op.f("fk_po_request_items_request_id_po_requests"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_po_request_items")),
        sa.UniqueConstraint("request_id", "line_number", name="uq_pri_line"),
        mysql_engine="InnoDB",
    )
    op.create_table(
        "processing_attempts",
        sa.Column("job_id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), nullable=False),
        sa.Column("attempt_number", mysql.INTEGER(unsigned=True), nullable=False),
        sa.Column("status", sa.String(length=16), server_default="RUNNING", nullable=False),
        sa.Column(
            "started_at",
            sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"),
            server_default=sa.text("CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
        sa.Column("finished_at", sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"), nullable=True),
        sa.Column("error_code", sa.String(length=100), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("error_details", sa.JSON(), nullable=True),
        sa.Column("is_retryable", sa.Boolean(), server_default="0", nullable=False),
        sa.Column("http_status", mysql.SMALLINT(unsigned=True), nullable=True),
        sa.Column("provider", sa.String(length=64), nullable=True),
        sa.Column("model", sa.String(length=128), nullable=True),
        sa.Column("provider_request_id", sa.String(length=255), nullable=True),
        sa.Column("duration_ms", mysql.INTEGER(unsigned=True), nullable=True),
        sa.Column(
            "id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), autoincrement=True, nullable=False
        ),
        sa.CheckConstraint(
            "status IN ('RUNNING', 'SUCCEEDED', 'FAILED')", name=op.f("ck_processing_attempts_pa_status")
        ),
        sa.CheckConstraint("attempt_number > 0", name=op.f("ck_processing_attempts_pa_attempt_number")),
        sa.ForeignKeyConstraint(
            ["job_id"],
            ["processing_jobs.id"],
            name=op.f("fk_processing_attempts_job_id_processing_jobs"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_processing_attempts")),
        sa.UniqueConstraint("job_id", "attempt_number", name="uq_pa_job_attempt"),
        mysql_engine="InnoDB",
    )
    op.create_table(
        "purchase_orders",
        sa.Column(
            "source_request_id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), nullable=False
        ),
        sa.Column("po_number", sa.String(length=100), nullable=False),
        sa.Column("po_date", sa.Date(), nullable=False),
        sa.Column("buyer_name", sa.String(length=255), nullable=False),
        sa.Column("supplier_name", sa.String(length=255), nullable=False),
        sa.Column("accepted_at", sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"), nullable=False),
        sa.Column(
            "id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), autoincrement=True, nullable=False
        ),
        sa.Column("currency", sa.CHAR(length=3), nullable=True),
        sa.Column("buyer_address", sa.Text(), nullable=True),
        sa.Column("buyer_gstin", sa.String(length=20), nullable=True),
        sa.Column("supplier_address", sa.Text(), nullable=True),
        sa.Column("supplier_gstin", sa.String(length=20), nullable=True),
        sa.Column("bill_to_name", sa.String(length=255), nullable=True),
        sa.Column("bill_to_address", sa.Text(), nullable=True),
        sa.Column("ship_to_name", sa.String(length=255), nullable=True),
        sa.Column("ship_to_address", sa.Text(), nullable=True),
        sa.Column("subtotal", mysql.DECIMAL(precision=18, scale=2), nullable=True),
        sa.Column("discount_amount", mysql.DECIMAL(precision=18, scale=2), nullable=True),
        sa.Column("tax_rate", mysql.DECIMAL(precision=7, scale=4), nullable=True),
        sa.Column("tax_amount", mysql.DECIMAL(precision=18, scale=2), nullable=True),
        sa.Column("grand_total", mysql.DECIMAL(precision=18, scale=2), nullable=True),
        sa.Column("requested_delivery_date", sa.Date(), nullable=True),
        sa.Column("delivery_instructions", sa.Text(), nullable=True),
        sa.Column("payment_terms", sa.Text(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "updated_at",
            sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"),
            server_default=sa.text("CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"),
            server_default=sa.text("CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["source_request_id"],
            ["po_requests.id"],
            name=op.f("fk_purchase_orders_source_request_id_po_requests"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_purchase_orders")),
        sa.UniqueConstraint("source_request_id", name="uq_po_source_request"),
        mysql_engine="InnoDB",
    )
    op.create_index("idx_po_accepted_at", "purchase_orders", ["accepted_at"], unique=False)
    op.create_index("idx_po_date", "purchase_orders", ["po_date"], unique=False)
    op.create_index("idx_po_number", "purchase_orders", ["po_number"], unique=False)
    op.create_table(
        "purchase_order_items",
        sa.Column(
            "purchase_order_id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), nullable=False
        ),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("quantity", mysql.DECIMAL(precision=18, scale=3), nullable=False),
        sa.Column(
            "id", sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql"), autoincrement=True, nullable=False
        ),
        sa.Column("line_number", mysql.INTEGER(unsigned=True), nullable=False),
        sa.Column("product_code", sa.String(length=100), nullable=True),
        sa.Column("hsn_code", sa.String(length=20), nullable=True),
        sa.Column("uom", sa.String(length=40), nullable=True),
        sa.Column("pack_size", sa.String(length=100), nullable=True),
        sa.Column("unit_price", mysql.DECIMAL(precision=18, scale=4), nullable=True),
        sa.Column("tax_rate", mysql.DECIMAL(precision=7, scale=4), nullable=True),
        sa.Column("line_amount", mysql.DECIMAL(precision=18, scale=2), nullable=True),
        sa.CheckConstraint("line_number > 0", name=op.f("ck_purchase_order_items_poi_line")),
        sa.CheckConstraint("quantity > 0", name=op.f("ck_purchase_order_items_poi_quantity")),
        sa.ForeignKeyConstraint(
            ["purchase_order_id"],
            ["purchase_orders.id"],
            name=op.f("fk_purchase_order_items_purchase_order_id_purchase_orders"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_purchase_order_items")),
        sa.UniqueConstraint("purchase_order_id", "line_number", name="uq_poi_line"),
        mysql_engine="InnoDB",
    )
    # ### end Alembic commands ###


def downgrade() -> None:
    op.drop_table("purchase_order_items")
    op.drop_index("idx_po_number", table_name="purchase_orders")
    op.drop_index("idx_po_date", table_name="purchase_orders")
    op.drop_index("idx_po_accepted_at", table_name="purchase_orders")
    op.drop_table("purchase_orders")
    op.drop_table("processing_attempts")
    op.drop_table("po_request_items")
    op.drop_index("idx_pj_due", table_name="processing_jobs")
    op.drop_table("processing_jobs")
    op.drop_index("idx_pr_status_created", table_name="po_requests")
    op.drop_index("idx_pr_po_number", table_name="po_requests")
    op.drop_table("po_requests")
    op.drop_index("idx_sd_source_received", table_name="source_documents")
    op.drop_index("idx_sd_classification", table_name="source_documents")
    op.drop_table("source_documents")
    # MySQL uses this index for the first_seen_sync_run_id foreign key. Dropping the
    # table removes both together; dropping the index first is rejected.
    op.drop_table("gmail_messages")
    op.drop_table("gmail_sync_runs")
    op.drop_table("gmail_connections")
    # ### end Alembic commands ###
