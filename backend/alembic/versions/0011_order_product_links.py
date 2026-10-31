"""Link accepted order lines to products and require the values acceptance already guarantees."""

import sqlalchemy as sa
from sqlalchemy.dialects import mysql

from alembic import context, op

revision = "0011_order_product_links"
down_revision = "0010_customer_master"
branch_labels = None
depends_on = None

ID = sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql")
UNIT_PRICE = mysql.DECIMAL(18, 4)

# Orders accepted before this migration take the product of the matched line check of the same line.
LINE_CHECK = """
JOIN purchase_orders AS po ON po.id = poi.purchase_order_id
{join} po_request_items AS pri ON pri.request_id = po.source_request_id AND pri.line_number = poi.line_number
{join} po_line_checks AS plc
    ON plc.request_item_id = pri.id AND plc.product_match_status = 'MATCHED' AND plc.product_id IS NOT NULL
""".strip()
FILL_PRODUCTS = f"""
UPDATE purchase_order_items AS poi
{LINE_CHECK.format(join="JOIN")}
SET poi.product_id = plc.product_id
"""
INCOMPLETE_ORDERS = f"""
SELECT CONCAT('order ', po.id, ' (', po.po_number, ')', COALESCE(CONCAT(' line ', poi.line_number), ''), ': ', problem)
FROM (
    SELECT poi.purchase_order_id AS order_id, poi.line_number, 'no matched product' AS problem
    FROM purchase_order_items AS poi
    {LINE_CHECK.format(join="LEFT JOIN")}
    WHERE plc.id IS NULL
    UNION ALL
    SELECT purchase_order_id, line_number, 'no unit price' FROM purchase_order_items WHERE unit_price IS NULL
    UNION ALL
    SELECT id, NULL, 'no customer' FROM purchase_orders WHERE customer_id IS NULL
    UNION ALL
    SELECT id, NULL, 'no ship-to address' FROM purchase_orders WHERE ship_to_address_id IS NULL
) AS issue
JOIN purchase_orders AS po ON po.id = issue.order_id
LEFT JOIN purchase_order_items AS poi ON poi.purchase_order_id = issue.order_id AND poi.line_number = issue.line_number
ORDER BY po.id, poi.line_number
"""


def upgrade():
    # Checked before any change: MySQL cannot roll back DDL, so a refusal must leave the schema untouched.
    if not context.is_offline_mode():
        problems = op.get_bind().scalars(sa.text(INCOMPLETE_ORDERS)).all()
        if problems:
            # Never guess a product, price or customer for an accepted order.
            raise RuntimeError("Accepted orders cannot be completed automatically: " + "; ".join(problems))
    op.add_column("purchase_order_items", sa.Column("product_id", ID, nullable=True))
    op.execute(FILL_PRODUCTS)
    op.alter_column("purchase_order_items", "product_id", existing_type=ID, nullable=False)
    op.alter_column("purchase_order_items", "unit_price", existing_type=UNIT_PRICE, nullable=False)
    op.alter_column("purchase_orders", "customer_id", existing_type=ID, nullable=False)
    op.alter_column("purchase_orders", "ship_to_address_id", existing_type=ID, nullable=False)
    op.create_index("idx_poi_product", "purchase_order_items", ["product_id"])
    op.create_foreign_key(
        op.f("fk_purchase_order_items_product_id_products"),
        "purchase_order_items",
        "products",
        ["product_id"],
        ["id"],
        ondelete="RESTRICT",
    )


def downgrade():
    op.drop_constraint(op.f("fk_purchase_order_items_product_id_products"), "purchase_order_items", type_="foreignkey")
    op.drop_index("idx_poi_product", table_name="purchase_order_items")
    op.drop_column("purchase_order_items", "product_id")
    op.alter_column("purchase_order_items", "unit_price", existing_type=UNIT_PRICE, nullable=True)
    op.alter_column("purchase_orders", "customer_id", existing_type=ID, nullable=True)
    op.alter_column("purchase_orders", "ship_to_address_id", existing_type=ID, nullable=True)
