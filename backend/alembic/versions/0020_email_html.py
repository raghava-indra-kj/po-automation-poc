"""Persist the HTML alternative alongside each outbound email's plain-text body."""

import sqlalchemy as sa

from alembic import op

revision = "0020_email_html"
down_revision = "0019_mailbox"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("outbound_emails", sa.Column("html_body", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("outbound_emails", "html_body")
