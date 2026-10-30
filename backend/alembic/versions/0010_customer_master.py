"""Customer master with delivery addresses, linked from PO requests and purchase orders."""

import sqlalchemy as sa
from sqlalchemy.dialects import mysql

from alembic import op

revision = "0010_customer_master"
down_revision = "0009_outbound_emails"
branch_labels = None
depends_on = None

ID = sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql")
DATETIME = sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql")
LINE_ISSUES = (
    "'PRICE_MISMATCH', 'MISSING_PO_PRICE', 'NOT_SUPPLIED', 'MISSING_CODE', 'NOT_FULL_SHIPPERS', 'BELOW_ONE_SHIPPER'"
)
LINE_ACTIONS = (
    "'USE_OUR_PRICE', 'KEEP_CUSTOMER_PRICE', 'MAP_PRODUCT', 'REMOVE_LINE', "
    "'APPLY_ROUNDED_QTY', 'ROUND_UP_TO_ONE_SHIPPER', 'KEEP_AS_ORDERED'"
)
LINE_FIELDS = "'unit_price', 'quantity', 'product_code'"
CUSTOMER_ISSUES = "'NEW_CUSTOMER', 'NEW_ADDRESS'"
CUSTOMER_ACTIONS = "'LINK_CUSTOMER', 'CREATE_CUSTOMER', 'LINK_ADDRESS', 'ADD_ADDRESS'"
CUSTOMER_FIELDS = "'customer', 'ship_to_address'"


def timestamps() -> list[sa.Column]:
    return [
        sa.Column(
            "updated_at",
            DATETIME,
            server_default=sa.text("CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
        sa.Column("created_at", DATETIME, server_default=sa.text("CURRENT_TIMESTAMP(6)"), nullable=False),
    ]


def _resolution_checks(*, line: str, issues: str, actions: str, fields: str) -> None:
    for name in ("plr_line", "plr_issue", "plr_action", "plr_field"):
        op.drop_constraint(op.f(f"ck_po_line_resolutions_{name}"), "po_line_resolutions", type_="check")
    op.create_check_constraint(op.f("ck_po_line_resolutions_plr_line"), "po_line_resolutions", line)
    op.create_check_constraint(op.f("ck_po_line_resolutions_plr_issue"), "po_line_resolutions", f"issue IN ({issues})")
    op.create_check_constraint(
        op.f("ck_po_line_resolutions_plr_action"), "po_line_resolutions", f"action IN ({actions})"
    )
    op.create_check_constraint(
        op.f("ck_po_line_resolutions_plr_field"), "po_line_resolutions", f"field IS NULL OR field IN ({fields})"
    )


def upgrade():
    op.create_table(
        "customers",
        sa.Column("id", ID, autoincrement=True, nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("gstin", sa.String(length=20), nullable=True),
        sa.Column("contact_email", sa.String(length=320), nullable=True),
        *timestamps(),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_customers")),
        sa.UniqueConstraint("gstin", name="uq_cust_gstin"),
        sa.UniqueConstraint("contact_email", name="uq_cust_contact_email"),
        mysql_engine="InnoDB",
    )
    op.create_table(
        "customer_addresses",
        sa.Column("id", ID, autoincrement=True, nullable=False),
        sa.Column("customer_id", ID, nullable=False),
        sa.Column("name", sa.String(length=255), nullable=True),
        sa.Column("address", sa.Text(), nullable=False),
        sa.Column("city", sa.String(length=100), nullable=True),
        sa.Column("region", sa.String(length=100), nullable=True),
        sa.Column("postal_code", sa.String(length=20), nullable=True),
        sa.Column("is_default", sa.Boolean(), server_default="0", nullable=False),
        *timestamps(),
        sa.ForeignKeyConstraint(
            ["customer_id"],
            ["customers.id"],
            name=op.f("fk_customer_addresses_customer_id_customers"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_customer_addresses")),
        mysql_engine="InnoDB",
    )
    for table in ("po_requests", "purchase_orders"):
        op.add_column(table, sa.Column("customer_id", ID, nullable=True))
        op.add_column(table, sa.Column("ship_to_address_id", ID, nullable=True))
        op.create_foreign_key(
            op.f(f"fk_{table}_customer_id_customers"),
            table,
            "customers",
            ["customer_id"],
            ["id"],
            ondelete="RESTRICT",
        )
        op.create_foreign_key(
            op.f(f"fk_{table}_ship_to_address_id_customer_addresses"),
            table,
            "customer_addresses",
            ["ship_to_address_id"],
            ["id"],
            ondelete="RESTRICT",
        )
    op.alter_column("po_line_resolutions", "line_number", existing_type=mysql.INTEGER(unsigned=True), nullable=True)
    _resolution_checks(
        line="line_number IS NULL OR line_number > 0",
        issues=f"{LINE_ISSUES}, {CUSTOMER_ISSUES}",
        actions=f"{LINE_ACTIONS}, {CUSTOMER_ACTIONS}",
        fields=f"{LINE_FIELDS}, {CUSTOMER_FIELDS}",
    )


def downgrade():
    if op.get_bind().scalar(sa.text("SELECT COUNT(*) FROM po_line_resolutions WHERE line_number IS NULL")):
        raise RuntimeError("Customer resolutions exist. Retain this migration when reverting the application build.")
    _resolution_checks(line="line_number > 0", issues=LINE_ISSUES, actions=LINE_ACTIONS, fields=LINE_FIELDS)
    op.alter_column("po_line_resolutions", "line_number", existing_type=mysql.INTEGER(unsigned=True), nullable=False)
    for table in ("purchase_orders", "po_requests"):
        op.drop_constraint(op.f(f"fk_{table}_ship_to_address_id_customer_addresses"), table, type_="foreignkey")
        op.drop_constraint(op.f(f"fk_{table}_customer_id_customers"), table, type_="foreignkey")
        op.drop_column(table, "ship_to_address_id")
        op.drop_column(table, "customer_id")
    op.drop_table("customer_addresses")
    op.drop_table("customers")
