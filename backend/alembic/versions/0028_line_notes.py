"""Store notes associated with individual order lines."""

import sqlalchemy as sa

from alembic import op

revision = "0028_line_notes"
down_revision = "0027_app_settings"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("po_request_items", sa.Column("notes", sa.Text(), nullable=True))
    op.add_column("purchase_order_items", sa.Column("notes", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("purchase_order_items", "notes")
    op.drop_column("po_request_items", "notes")
