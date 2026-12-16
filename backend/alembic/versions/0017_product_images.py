"""Optional product image stored in backend file storage."""

import sqlalchemy as sa

from alembic import op

revision = "0017_product_images"
down_revision = "0015_po_unit_conversion"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("products", sa.Column("image_file", sa.String(40), nullable=True))


def downgrade() -> None:
    op.drop_column("products", "image_file")
