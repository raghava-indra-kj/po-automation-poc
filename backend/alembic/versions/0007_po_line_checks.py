"""Per-line product, price and shipper-size check results for PO requests."""

import sqlalchemy as sa
from sqlalchemy.dialects import mysql

from alembic import op

revision = "0007_po_line_checks"
down_revision = "0006_product_master"
branch_labels = None
depends_on = None

ID = sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql")


def upgrade():
    op.create_table(
        "po_line_checks",
        sa.Column("id", ID, autoincrement=True, nullable=False),
        sa.Column("request_item_id", ID, nullable=False),
        sa.Column("product_id", ID, nullable=True),
        sa.Column("product_match_status", sa.String(length=24), nullable=False),
        sa.Column("list_price", mysql.DECIMAL(precision=18, scale=4), nullable=True),
        sa.Column("discount_pct", mysql.DECIMAL(precision=5, scale=2), nullable=True),
        sa.Column("expected_unit_price", mysql.DECIMAL(precision=18, scale=4), nullable=True),
        sa.Column("price_status", sa.String(length=24), nullable=False),
        sa.Column("shipper_size", mysql.INTEGER(unsigned=True), nullable=True),
        sa.Column("suggested_quantity", mysql.DECIMAL(precision=18, scale=3), nullable=True),
        sa.Column("quantity_status", sa.String(length=24), nullable=False),
        sa.Column("checked_at", sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"), nullable=False),
        sa.CheckConstraint(
            "product_match_status IN ('MATCHED', 'NOT_SUPPLIED', 'MISSING_CODE')",
            name=op.f("ck_po_line_checks_plc_product_match"),
        ),
        sa.CheckConstraint(
            "price_status IN ('MATCH', 'MISMATCH', 'MISSING_PO_PRICE', 'NOT_CHECKED')",
            name=op.f("ck_po_line_checks_plc_price"),
        ),
        sa.CheckConstraint(
            "quantity_status IN ('FULL_SHIPPERS', 'NOT_FULL_SHIPPERS', 'BELOW_ONE_SHIPPER', 'NOT_CHECKED')",
            name=op.f("ck_po_line_checks_plc_quantity"),
        ),
        sa.ForeignKeyConstraint(
            ["request_item_id"],
            ["po_request_items.id"],
            name=op.f("fk_po_line_checks_request_item_id_po_request_items"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["product_id"],
            ["products.id"],
            name=op.f("fk_po_line_checks_product_id_products"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_po_line_checks")),
        sa.UniqueConstraint("request_item_id", name="uq_plc_item"),
        mysql_engine="InnoDB",
    )


def downgrade():
    op.drop_table("po_line_checks")
