"""Append-only log of reviewer resolution actions on flagged PO request lines."""

import sqlalchemy as sa
from sqlalchemy.dialects import mysql

from alembic import op

revision = "0008_po_line_resolutions"
down_revision = "0007_po_line_checks"
branch_labels = None
depends_on = None

ID = sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql")


def upgrade():
    op.create_table(
        "po_line_resolutions",
        sa.Column("id", ID, autoincrement=True, nullable=False),
        sa.Column("request_id", ID, nullable=False),
        sa.Column("line_number", mysql.INTEGER(unsigned=True), nullable=False),
        sa.Column("issue", sa.String(length=32), nullable=False),
        sa.Column("action", sa.String(length=32), nullable=False),
        sa.Column("field", sa.String(length=24), nullable=True),
        sa.Column("old_value", sa.String(length=255), nullable=True),
        sa.Column("new_value", sa.String(length=255), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"),
            server_default=sa.text("CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
        sa.CheckConstraint("line_number > 0", name=op.f("ck_po_line_resolutions_plr_line")),
        sa.CheckConstraint(
            "issue IN ('PRICE_MISMATCH', 'MISSING_PO_PRICE', 'NOT_SUPPLIED', 'MISSING_CODE', "
            "'NOT_FULL_SHIPPERS', 'BELOW_ONE_SHIPPER')",
            name=op.f("ck_po_line_resolutions_plr_issue"),
        ),
        sa.CheckConstraint(
            "action IN ('USE_OUR_PRICE', 'KEEP_CUSTOMER_PRICE', 'MAP_PRODUCT', 'REMOVE_LINE', "
            "'APPLY_ROUNDED_QTY', 'ROUND_UP_TO_ONE_SHIPPER', 'KEEP_AS_ORDERED')",
            name=op.f("ck_po_line_resolutions_plr_action"),
        ),
        sa.CheckConstraint(
            "field IS NULL OR field IN ('unit_price', 'quantity', 'product_code')",
            name=op.f("ck_po_line_resolutions_plr_field"),
        ),
        sa.ForeignKeyConstraint(
            ["request_id"],
            ["po_requests.id"],
            name=op.f("fk_po_line_resolutions_request_id_po_requests"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_po_line_resolutions")),
        mysql_engine="InnoDB",
    )
    op.create_index("idx_plr_request_line", "po_line_resolutions", ["request_id", "line_number"])


def downgrade():
    # The index backs the request foreign key, so MySQL only drops it together with the table.
    op.drop_table("po_line_resolutions")
