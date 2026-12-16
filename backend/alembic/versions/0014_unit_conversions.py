"""Store verified alternate units and their conversion factors per product."""

import sqlalchemy as sa
from sqlalchemy.dialects import mysql

from alembic import context, op

revision = "0014_unit_conversions"
down_revision = "0013_delivery_plans"
branch_labels = None
depends_on = None

ID = sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql")
DATETIME = sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql")


def upgrade():
    op.create_table(
        "product_unit_conversions",
        sa.Column("id", ID, autoincrement=True, nullable=False),
        sa.Column("product_id", ID, nullable=False),
        sa.Column("alternate_unit", sa.String(40), nullable=False),
        sa.Column(
            "unit_key",
            sa.String(80).with_variant(mysql.VARCHAR(80, charset="utf8mb4", collation="utf8mb4_bin"), "mysql"),
            nullable=False,
        ),
        sa.Column("factor", mysql.DECIMAL(18, 6), nullable=False),
        sa.Column("created_at", DATETIME, server_default=sa.text("CURRENT_TIMESTAMP(6)"), nullable=False),
        sa.Column(
            "updated_at",
            DATETIME,
            server_default=sa.text("CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_product_unit_conversions")),
        sa.UniqueConstraint("product_id", "unit_key", name="uq_puc_product_unit"),
        sa.ForeignKeyConstraint(
            ["product_id"],
            ["products.id"],
            name=op.f("fk_product_unit_conversions_product_id_products"),
            ondelete="CASCADE",
        ),
        sa.CheckConstraint("TRIM(alternate_unit) <> ''", name=op.f("ck_product_unit_conversions_puc_alternate_unit")),
        sa.CheckConstraint("TRIM(unit_key) <> ''", name=op.f("ck_product_unit_conversions_puc_unit_key")),
        sa.CheckConstraint("factor > 0", name=op.f("ck_product_unit_conversions_puc_factor")),
        mysql_engine="InnoDB",
    )


def downgrade():
    if not context.is_offline_mode() and op.get_bind().scalar(
        sa.text("SELECT 1 FROM product_unit_conversions LIMIT 1")
    ):
        raise RuntimeError("Product conversion rules exist. Retain this migration when reverting the app.")
    op.drop_table("product_unit_conversions")
