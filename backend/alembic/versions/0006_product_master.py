"""Product master with list price, shipper size and quantity-based discount slabs."""

import sqlalchemy as sa
from sqlalchemy.dialects import mysql

from alembic import op

revision = "0006_product_master"
down_revision = "0005_contact_intake"
branch_labels = None
depends_on = None

ID = sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql")
DATETIME = sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql")


def timestamps() -> list[sa.Column]:
    return [
        sa.Column(
            "updated_at",
            DATETIME,
            server_default=sa.text("CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
        sa.Column("created_at", DATETIME, server_default=sa.text("CURRENT_TIMESTAMP(6)"), nullable=False),
    ]


def upgrade():
    op.create_table(
        "products",
        sa.Column("id", ID, autoincrement=True, nullable=False),
        sa.Column("sku", sa.String(length=100), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("uom", sa.String(length=40), nullable=False),
        sa.Column("shipper_size", mysql.INTEGER(unsigned=True), nullable=False),
        sa.Column("list_price", mysql.DECIMAL(precision=18, scale=4), nullable=False),
        *timestamps(),
        sa.CheckConstraint("shipper_size >= 1", name=op.f("ck_products_prod_shipper_size")),
        sa.CheckConstraint("list_price >= 0", name=op.f("ck_products_prod_list_price")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_products")),
        sa.UniqueConstraint("sku", name="uq_prod_sku"),
        mysql_engine="InnoDB",
    )
    op.create_table(
        "product_discount_slabs",
        sa.Column("id", ID, autoincrement=True, nullable=False),
        sa.Column("product_id", ID, nullable=False),
        sa.Column("min_quantity", mysql.DECIMAL(precision=18, scale=3), nullable=False),
        sa.Column("max_quantity", mysql.DECIMAL(precision=18, scale=3), nullable=True),
        sa.Column("discount_pct", mysql.DECIMAL(precision=5, scale=2), nullable=False),
        *timestamps(),
        sa.CheckConstraint("min_quantity > 0", name=op.f("ck_product_discount_slabs_pds_min_quantity")),
        sa.CheckConstraint(
            "max_quantity IS NULL OR max_quantity >= min_quantity",
            name=op.f("ck_product_discount_slabs_pds_max_quantity"),
        ),
        sa.CheckConstraint(
            "discount_pct >= 0 AND discount_pct <= 100", name=op.f("ck_product_discount_slabs_pds_discount_pct")
        ),
        sa.ForeignKeyConstraint(
            ["product_id"],
            ["products.id"],
            name=op.f("fk_product_discount_slabs_product_id_products"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_product_discount_slabs")),
        sa.UniqueConstraint("product_id", "min_quantity", name="uq_pds_min_quantity"),
        mysql_engine="InnoDB",
    )


def downgrade():
    op.drop_table("product_discount_slabs")
    op.drop_table("products")
