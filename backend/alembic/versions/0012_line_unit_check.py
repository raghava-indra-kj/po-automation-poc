"""Compare each PO line's unit with the product's unit and allow the Unit differs warning to be resolved."""

import sqlalchemy as sa

from alembic import op

revision = "0012_line_unit_check"
down_revision = "0011_order_product_links"
branch_labels = None
depends_on = None

ISSUES = (
    "'PRICE_MISMATCH', 'MISSING_PO_PRICE', 'NOT_SUPPLIED', 'MISSING_CODE', 'NOT_FULL_SHIPPERS', "
    "'BELOW_ONE_SHIPPER', 'NEW_CUSTOMER', 'NEW_ADDRESS'"
)
ISSUES_WITH_UNIT = (
    "'PRICE_MISMATCH', 'MISSING_PO_PRICE', 'NOT_SUPPLIED', 'MISSING_CODE', 'NOT_FULL_SHIPPERS', "
    "'BELOW_ONE_SHIPPER', 'UNIT_MISMATCH', 'NEW_CUSTOMER', 'NEW_ADDRESS'"
)


def _issue_check(issues: str) -> None:
    op.drop_constraint(op.f("ck_po_line_resolutions_plr_issue"), "po_line_resolutions", type_="check")
    op.create_check_constraint(op.f("ck_po_line_resolutions_plr_issue"), "po_line_resolutions", f"issue IN ({issues})")


def upgrade():
    # Saved results start as not checked; the next re-check (line edit, product change or Accept) fills them in.
    op.add_column(
        "po_line_checks",
        sa.Column("unit_status", sa.String(length=16), server_default="NOT_CHECKED", nullable=False),
    )
    op.create_check_constraint(
        op.f("ck_po_line_checks_plc_unit"), "po_line_checks", "unit_status IN ('MATCH', 'MISMATCH', 'NOT_CHECKED')"
    )
    _issue_check(ISSUES_WITH_UNIT)


def downgrade():
    if op.get_bind().scalar(sa.text("SELECT COUNT(*) FROM po_line_resolutions WHERE issue = 'UNIT_MISMATCH'")):
        raise RuntimeError("Unit resolutions exist. Retain this migration when reverting the application build.")
    _issue_check(ISSUES)
    op.drop_constraint(op.f("ck_po_line_checks_plc_unit"), "po_line_checks", type_="check")
    op.drop_column("po_line_checks", "unit_status")
