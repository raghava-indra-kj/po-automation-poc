"""Record the original and standardized values of confirmed PO unit conversions."""

import sqlalchemy as sa

from alembic import context, op

revision = "0015_po_unit_conversion"
down_revision = "0014_unit_conversions"
branch_labels = None
depends_on = None

OLD_ACTIONS = (
    "'USE_OUR_PRICE', 'KEEP_CUSTOMER_PRICE', 'MAP_PRODUCT', 'REMOVE_LINE', 'APPLY_ROUNDED_QTY', "
    "'ROUND_UP_TO_ONE_SHIPPER', 'KEEP_AS_ORDERED', 'LINK_CUSTOMER', 'CREATE_CUSTOMER', 'LINK_ADDRESS', 'ADD_ADDRESS'"
)


def _action_check(actions: str) -> None:
    name = op.f("ck_po_line_resolutions_plr_action")
    op.drop_constraint(name, "po_line_resolutions", type_="check")
    op.create_check_constraint(name, "po_line_resolutions", f"action IN ({actions})")


def upgrade() -> None:
    op.add_column("po_line_resolutions", sa.Column("unit_conversion", sa.JSON(none_as_null=True), nullable=True))
    _action_check(OLD_ACTIONS + ", 'CONFIRM_CONVERSION'")


def downgrade() -> None:
    if not context.is_offline_mode() and op.get_bind().scalar(
        sa.text("SELECT COUNT(*) FROM po_line_resolutions WHERE action = 'CONFIRM_CONVERSION'")
    ):
        raise RuntimeError("PO unit conversions exist. Retain this migration when reverting the application build.")
    _action_check(OLD_ACTIONS)
    op.drop_column("po_line_resolutions", "unit_conversion")
