"""Store imported product image URLs without downloading remote files."""

import sqlalchemy as sa

from alembic import op

revision = "0024_product_image_urls"
down_revision = "0023_convert_to_our_unit"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("products", sa.Column("image_url", sa.String(2048), nullable=True))


def downgrade() -> None:
    op.drop_column("products", "image_url")
