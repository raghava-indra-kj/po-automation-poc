"""Product tax rates, the line tax check, and totals calculated from the lines.

Drops the order-level tax rate and discount, and the line pack size. The printed grand total and
line amounts are kept on draft requests only, as evidence to compare against.
"""

import sqlalchemy as sa
from sqlalchemy.dialects import mysql

from alembic import op

revision = "0018_line_tax_totals"
down_revision = "0017_product_images"
branch_labels = None
depends_on = None

ISSUES = (
    "'PRICE_MISMATCH', 'MISSING_PO_PRICE', 'NOT_SUPPLIED', 'MISSING_CODE', 'NOT_FULL_SHIPPERS', "
    "'BELOW_ONE_SHIPPER', 'UNIT_MISMATCH', 'TAX_MISMATCH', 'MISSING_PO_TAX', 'NEW_CUSTOMER', 'NEW_ADDRESS'"
)
ACTIONS = (
    "'USE_OUR_PRICE', 'KEEP_CUSTOMER_PRICE', 'MAP_PRODUCT', 'REMOVE_LINE', 'APPLY_ROUNDED_QTY', "
    "'ROUND_UP_TO_ONE_SHIPPER', 'KEEP_AS_ORDERED', 'CONFIRM_CONVERSION', 'USE_OUR_TAX_RATE', "
    "'KEEP_CUSTOMER_TAX_RATE', 'LINK_CUSTOMER', 'CREATE_CUSTOMER', 'LINK_ADDRESS', 'ADD_ADDRESS'"
)
FIELDS = "'unit_price', 'quantity', 'product_code', 'tax_rate', 'customer', 'ship_to_address'"


def _replace_check(name: str, table: str, condition: str) -> None:
    op.drop_constraint(op.f(name), table, type_="check")
    op.create_check_constraint(op.f(name), table, condition)


def upgrade() -> None:
    op.add_column("products", sa.Column("tax_rate", mysql.DECIMAL(5, 2), nullable=False))
    op.create_check_constraint(op.f("ck_products_prod_tax_rate"), "products", "tax_rate >= 0 AND tax_rate <= 100")

    for table in ("po_requests", "purchase_orders"):
        op.drop_column(table, "discount_amount")
        op.drop_column(table, "tax_rate")
    for table in ("po_request_items", "purchase_order_items"):
        op.drop_column(table, "pack_size")
    op.add_column("po_requests", sa.Column("printed_grand_total", mysql.DECIMAL(18, 2), nullable=True))
    op.add_column("po_request_items", sa.Column("printed_line_amount", mysql.DECIMAL(18, 2), nullable=True))

    for name in ("subtotal", "tax_amount", "grand_total"):
        op.alter_column("purchase_orders", name, existing_type=mysql.DECIMAL(18, 2), nullable=False)
    op.alter_column("purchase_order_items", "tax_rate", existing_type=mysql.DECIMAL(7, 4), nullable=False)
    op.alter_column("purchase_order_items", "line_amount", existing_type=mysql.DECIMAL(18, 2), nullable=False)

    op.add_column("po_line_checks", sa.Column("expected_tax_rate", mysql.DECIMAL(5, 2), nullable=True))
    op.add_column(
        "po_line_checks", sa.Column("tax_status", sa.String(24), nullable=False, server_default="NOT_CHECKED")
    )
    op.create_check_constraint(
        op.f("ck_po_line_checks_plc_tax"),
        "po_line_checks",
        "tax_status IN ('MATCH', 'MISMATCH', 'MISSING_PO_TAX', 'NOT_CHECKED')",
    )

    _replace_check("ck_po_line_resolutions_plr_issue", "po_line_resolutions", f"issue IN ({ISSUES})")
    _replace_check("ck_po_line_resolutions_plr_action", "po_line_resolutions", f"action IN ({ACTIONS})")
    _replace_check("ck_po_line_resolutions_plr_field", "po_line_resolutions", f"field IS NULL OR field IN ({FIELDS})")


def downgrade() -> None:
    raise NotImplementedError("This application has no data to preserve; recreate the database instead.")
