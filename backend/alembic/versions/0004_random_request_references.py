"""Add stable public Request references and backfill existing Requests.

Revision ID: 0004_random_request_references
Revises: 0003_fixed_inr_currency
"""

from collections.abc import Sequence
from secrets import choice

import sqlalchemy as sa
from sqlalchemy.dialects import mysql
from sqlalchemy.exc import IntegrityError

from alembic import context, op

revision: str = "0004_random_request_references"
down_revision: str | None = "0003_fixed_inr_currency"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None

ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
REFERENCE_TYPE = mysql.VARCHAR(16, charset="ascii", collation="ascii_bin")


def upgrade() -> None:
    op.add_column("po_requests", sa.Column("reference", REFERENCE_TYPE, nullable=True))
    op.create_unique_constraint("uq_pr_reference", "po_requests", ["reference"])
    if context.is_offline_mode():
        # MySQL RANDOM_BYTES is independent of row IDs; 32 symbols avoid modulo bias.
        characters = ", ".join(f"SUBSTRING('{ALPHABET}', MOD(ORD(RANDOM_BYTES(1)), 32) + 1, 1)" for _ in range(12))
        op.execute(
            f"UPDATE po_requests SET reference = CONCAT('REQ-', {characters}), updated_at = updated_at "
            "WHERE reference IS NULL"
        )
    else:
        connection = op.get_bind()
        requests = sa.table(
            "po_requests",
            sa.column("id", sa.BigInteger()),
            sa.column("reference", REFERENCE_TYPE),
            sa.column("updated_at", sa.DateTime()),
        )
        while ids := connection.scalars(
            sa.select(requests.c.id).where(requests.c.reference.is_(None)).order_by(requests.c.id).limit(500)
        ).all():
            for request_id in ids:
                for attempt in range(10):
                    reference = "REQ-" + "".join(choice(ALPHABET) for _ in range(12))
                    try:
                        with connection.begin_nested():
                            connection.execute(
                                requests.update()
                                .where(requests.c.id == request_id)
                                .values(reference=reference, updated_at=requests.c.updated_at)
                            )
                        break
                    except IntegrityError as error:
                        if "uq_pr_reference" not in str(error.orig) or attempt == 9:
                            raise
    op.alter_column("po_requests", "reference", existing_type=REFERENCE_TYPE, nullable=False)


def downgrade() -> None:
    op.drop_constraint("uq_pr_reference", "po_requests", type_="unique")
    op.drop_column("po_requests", "reference")
