"""Persist application settings independently of demo data."""

import sqlalchemy as sa

from alembic import op

revision = "0027_app_settings"
down_revision = "0026_source_line_number"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "app_settings",
        sa.Column("key", sa.String(64), nullable=False),
        sa.Column("value", sa.String(128), nullable=False),
        sa.PrimaryKeyConstraint("key"),
        mysql_engine="InnoDB",
    )


def downgrade() -> None:
    op.drop_table("app_settings")
