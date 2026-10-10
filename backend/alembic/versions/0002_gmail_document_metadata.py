"""Persist Gmail sync pagination and temporary PO-candidate email metadata.

Revision ID: 0002_gmail_document_metadata
Revises: 0001_initial_schema
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0002_gmail_document_metadata"
down_revision: str | None = "0001_initial_schema"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "gmail_sync_runs", sa.Column("next_page_token", sa.String(2048, collation="utf8mb4_bin"), nullable=True)
    )
    op.add_column("source_documents", sa.Column("sender_email", sa.String(320), nullable=True))
    op.add_column("source_documents", sa.Column("email_subject", sa.String(500), nullable=True))


def downgrade() -> None:
    op.drop_column("source_documents", "email_subject")
    op.drop_column("source_documents", "sender_email")
    op.drop_column("gmail_sync_runs", "next_page_token")
