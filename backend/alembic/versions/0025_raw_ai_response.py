"""Keep the original extraction response for each processing attempt."""

import sqlalchemy as sa
from sqlalchemy.dialects import mysql

from alembic import op

revision = "0025_raw_ai_response"
down_revision = "0024_product_image_urls"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("processing_attempts", sa.Column("raw_ai_response", mysql.LONGTEXT(), nullable=True))


def downgrade() -> None:
    op.drop_column("processing_attempts", "raw_ai_response")
