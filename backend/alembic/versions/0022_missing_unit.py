"""A line without a unit gets its own issue, resolved by using our unit or removing the line."""

from alembic import op

revision = "0022_missing_unit"
down_revision = "0021_our_price_and_tax_only"
branch_labels = None
depends_on = None

UNIT_STATUSES = "'MATCH', 'MISMATCH', 'MISSING', 'NOT_CHECKED'"
ISSUES = (
    "'PRICE_MISMATCH', 'MISSING_PO_PRICE', 'NOT_SUPPLIED', 'MISSING_CODE', 'NOT_FULL_SHIPPERS', "
    "'BELOW_ONE_SHIPPER', 'UNIT_MISMATCH', 'MISSING_UNIT', 'TAX_MISMATCH', 'MISSING_PO_TAX', 'NEW_CUSTOMER', "
    "'NEW_ADDRESS'"
)
ACTIONS = (
    "'USE_OUR_PRICE', 'MAP_PRODUCT', 'REMOVE_LINE', 'APPLY_ROUNDED_QTY', 'ROUND_UP_TO_ONE_SHIPPER', "
    "'KEEP_AS_ORDERED', 'CONFIRM_CONVERSION', 'USE_OUR_TAX_RATE', 'USE_OUR_UNIT', 'LINK_CUSTOMER', "
    "'CREATE_CUSTOMER', 'LINK_ADDRESS', 'ADD_ADDRESS'"
)
FIELDS = "'unit_price', 'quantity', 'product_code', 'tax_rate', 'uom', 'customer', 'ship_to_address'"


def _replace_check(name: str, table: str, condition: str) -> None:
    op.drop_constraint(op.f(name), table, type_="check")
    op.create_check_constraint(op.f(name), table, condition)


def upgrade() -> None:
    _replace_check("ck_po_line_checks_plc_unit", "po_line_checks", f"unit_status IN ({UNIT_STATUSES})")
    _replace_check("ck_po_line_resolutions_plr_issue", "po_line_resolutions", f"issue IN ({ISSUES})")
    _replace_check("ck_po_line_resolutions_plr_action", "po_line_resolutions", f"action IN ({ACTIONS})")
    _replace_check("ck_po_line_resolutions_plr_field", "po_line_resolutions", f"field IS NULL OR field IN ({FIELDS})")


def downgrade() -> None:
    raise NotImplementedError("This application has no data to preserve; recreate the database instead.")
