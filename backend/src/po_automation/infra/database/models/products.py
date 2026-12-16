"""Product master data, quantity-based discounts and alternate-unit conversions."""

from decimal import Decimal

from sqlalchemy import CheckConstraint, ForeignKey, String, UniqueConstraint
from sqlalchemy.dialects import mysql
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..base import ID_TYPE, UNSIGNED_INT, Base, IdentifierMixin, TimestampsMixin


class Product(IdentifierMixin, TimestampsMixin, Base):
    __tablename__ = "products"
    __table_args__ = (
        UniqueConstraint("sku", name="uq_prod_sku"),
        CheckConstraint("shipper_size >= 1", name="prod_shipper_size"),
        CheckConstraint("list_price >= 0", name="prod_list_price"),
        CheckConstraint("tax_rate >= 0 AND tax_rate <= 100", name="prod_tax_rate"),
        {"mysql_engine": "InnoDB"},
    )

    sku: Mapped[str] = mapped_column(String(100), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    uom: Mapped[str] = mapped_column(String(40), nullable=False)
    shipper_size: Mapped[int] = mapped_column(UNSIGNED_INT, nullable=False)
    list_price: Mapped[Decimal] = mapped_column(mysql.DECIMAL(18, 4), nullable=False)
    # GST percentage charged on this product; each PO line is checked against it.
    tax_rate: Mapped[Decimal] = mapped_column(mysql.DECIMAL(5, 2), nullable=False)
    image_file: Mapped[str | None] = mapped_column(String(40), nullable=True)
    image_url: Mapped[str | None] = mapped_column(String(2048), nullable=True)

    discount_slabs: Mapped[list[ProductDiscountSlab]] = relationship(
        back_populates="product", passive_deletes=True, order_by="ProductDiscountSlab.min_quantity"
    )


class ProductDiscountSlab(IdentifierMixin, TimestampsMixin, Base):
    __tablename__ = "product_discount_slabs"
    __table_args__ = (
        UniqueConstraint("product_id", "min_quantity", name="uq_pds_min_quantity"),
        CheckConstraint("min_quantity > 0", name="pds_min_quantity"),
        CheckConstraint("max_quantity IS NULL OR max_quantity >= min_quantity", name="pds_max_quantity"),
        CheckConstraint("discount_pct >= 0 AND discount_pct <= 100", name="pds_discount_pct"),
        {"mysql_engine": "InnoDB"},
    )

    product_id: Mapped[int] = mapped_column(ID_TYPE, ForeignKey("products.id", ondelete="CASCADE"), nullable=False)
    min_quantity: Mapped[Decimal] = mapped_column(mysql.DECIMAL(18, 3), nullable=False)
    max_quantity: Mapped[Decimal | None] = mapped_column(mysql.DECIMAL(18, 3))
    discount_pct: Mapped[Decimal] = mapped_column(mysql.DECIMAL(5, 2), nullable=False)

    product: Mapped[Product] = relationship(back_populates="discount_slabs")


class ProductUnitConversion(IdentifierMixin, TimestampsMixin, Base):
    __tablename__ = "product_unit_conversions"
    __table_args__ = (
        UniqueConstraint("product_id", "unit_key", name="uq_puc_product_unit"),
        CheckConstraint("TRIM(alternate_unit) <> ''", name="puc_alternate_unit"),
        CheckConstraint("TRIM(unit_key) <> ''", name="puc_unit_key"),
        CheckConstraint("factor > 0", name="puc_factor"),
        {"mysql_engine": "InnoDB"},
    )

    product_id: Mapped[int] = mapped_column(ID_TYPE, ForeignKey("products.id", ondelete="CASCADE"), nullable=False)
    alternate_unit: Mapped[str] = mapped_column(String(40), nullable=False)
    unit_key: Mapped[str] = mapped_column(
        String(80).with_variant(mysql.VARCHAR(80, charset="utf8mb4", collation="utf8mb4_bin"), "mysql"), nullable=False
    )
    factor: Mapped[Decimal] = mapped_column(mysql.DECIMAL(18, 6), nullable=False)
