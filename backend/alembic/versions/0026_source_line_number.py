"""Preserve line identifiers printed on purchase orders."""

import sqlalchemy as sa

from alembic import op

revision = "0026_source_line_number"
down_revision = "0025_raw_ai_response"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("po_request_items", sa.Column("source_line_number", sa.String(100), nullable=True))
    op.add_column("purchase_order_items", sa.Column("source_line_number", sa.String(100), nullable=True))


def downgrade() -> None:
    op.drop_column("purchase_order_items", "source_line_number")
    op.drop_column("po_request_items", "source_line_number")
