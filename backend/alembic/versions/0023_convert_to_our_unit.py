"""A line in a unit we do not stock is converted on the line itself, without adding the unit to the product."""

from alembic import op

revision = "0023_convert_to_our_unit"
down_revision = "0022_missing_unit"
branch_labels = None
depends_on = None

ACTIONS = (
    "'USE_OUR_PRICE', 'MAP_PRODUCT', 'REMOVE_LINE', 'APPLY_ROUNDED_QTY', 'ROUND_UP_TO_ONE_SHIPPER', "
    "'KEEP_AS_ORDERED', 'CONFIRM_CONVERSION', 'USE_OUR_TAX_RATE', 'USE_OUR_UNIT', 'CONVERT_TO_OUR_UNIT', "
    "'LINK_CUSTOMER', 'CREATE_CUSTOMER', 'LINK_ADDRESS', 'ADD_ADDRESS'"
)


def upgrade() -> None:
    op.drop_constraint(op.f("ck_po_line_resolutions_plr_action"), "po_line_resolutions", type_="check")
    op.create_check_constraint(
        op.f("ck_po_line_resolutions_plr_action"), "po_line_resolutions", f"action IN ({ACTIONS})"
    )


def downgrade() -> None:
    raise NotImplementedError("This application has no data to preserve; recreate the database instead.")
