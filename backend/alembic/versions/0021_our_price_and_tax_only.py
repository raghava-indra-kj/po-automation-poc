"""Price and tax mismatches always resolve to our values: drop the two "keep the customer's value" actions.

Earlier decisions recorded with those actions are removed with them; the application has no data to preserve.
"""

from alembic import op

revision = "0021_our_price_and_tax_only"
down_revision = "0020_email_html"
branch_labels = None
depends_on = None

ACTIONS = (
    "'USE_OUR_PRICE', 'MAP_PRODUCT', 'REMOVE_LINE', 'APPLY_ROUNDED_QTY', 'ROUND_UP_TO_ONE_SHIPPER', "
    "'KEEP_AS_ORDERED', 'CONFIRM_CONVERSION', 'USE_OUR_TAX_RATE', 'LINK_CUSTOMER', 'CREATE_CUSTOMER', "
    "'LINK_ADDRESS', 'ADD_ADDRESS'"
)


def upgrade() -> None:
    op.execute("DELETE FROM po_line_resolutions WHERE action IN ('KEEP_CUSTOMER_PRICE', 'KEEP_CUSTOMER_TAX_RATE')")
    op.drop_constraint(op.f("ck_po_line_resolutions_plr_action"), "po_line_resolutions", type_="check")
    op.create_check_constraint(
        op.f("ck_po_line_resolutions_plr_action"), "po_line_resolutions", f"action IN ({ACTIONS})"
    )


def downgrade() -> None:
    raise NotImplementedError("This application has no data to preserve; recreate the database instead.")
