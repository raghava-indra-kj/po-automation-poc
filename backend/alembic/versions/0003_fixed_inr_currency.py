"""Standardize existing records and enforce INR as the only currency.

Revision ID: 0003_fixed_inr_currency
Revises: 0002_gmail_document_metadata

Numeric amounts and audit timestamps are preserved. Downgrade relaxes the schema;
it does not restore historical currency codes or perform exchange-rate conversion.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import mysql

from alembic import op

revision: str = "0003_fixed_inr_currency"
down_revision: str | None = "0002_gmail_document_metadata"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    for table, name in (("po_requests", "pr_currency"), ("purchase_orders", "po_currency")):
        op.execute(
            sa.text(
                f"UPDATE {table} SET currency = 'INR', updated_at = updated_at "
                "WHERE currency IS NULL OR BINARY currency <> 'INR'"
            )
        )
        op.alter_column(
            table,
            "currency",
            existing_type=sa.CHAR(3),
            type_=mysql.CHAR(3, charset="ascii", collation="ascii_bin"),
            existing_nullable=True,
            nullable=False,
            server_default="INR",
        )
        op.create_check_constraint(op.f(f"ck_{table}_{name}"), table, "currency = 'INR'")


def downgrade() -> None:
    for table, name in (("purchase_orders", "po_currency"), ("po_requests", "pr_currency")):
        op.drop_constraint(op.f(f"ck_{table}_{name}"), table, type_="check")
        op.alter_column(
            table,
            "currency",
            existing_type=mysql.CHAR(3, charset="ascii", collation="ascii_bin"),
            type_=sa.CHAR(3),
            existing_nullable=False,
            nullable=True,
            existing_server_default="INR",
            server_default=None,
        )
