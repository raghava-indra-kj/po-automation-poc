"""Per-line comparison of a PO request against the product master, replaced on every re-check."""

from datetime import datetime
from decimal import Decimal

from sqlalchemy import CheckConstraint, ForeignKey, String, UniqueConstraint
from sqlalchemy.dialects import mysql
from sqlalchemy.orm import Mapped, mapped_column

from ..base import ID_TYPE, UNSIGNED_INT, UTC_DATETIME, Base, IdentifierMixin

PRODUCT_MATCH_STATUSES = ("MATCHED", "NOT_SUPPLIED", "MISSING_CODE")
PRICE_STATUSES = ("MATCH", "MISMATCH", "MISSING_PO_PRICE", "NOT_CHECKED")
QUANTITY_STATUSES = ("FULL_SHIPPERS", "NOT_FULL_SHIPPERS", "BELOW_ONE_SHIPPER", "NOT_CHECKED")
UNIT_STATUSES = ("MATCH", "MISMATCH", "MISSING", "NOT_CHECKED")
TAX_STATUSES = ("MATCH", "MISMATCH", "MISSING_PO_TAX", "NOT_CHECKED")


def _status_check(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


class PoLineCheck(IdentifierMixin, Base):
    __tablename__ = "po_line_checks"
    __table_args__ = (
        UniqueConstraint("request_item_id", name="uq_plc_item"),
        CheckConstraint(_status_check("product_match_status", PRODUCT_MATCH_STATUSES), name="plc_product_match"),
        CheckConstraint(_status_check("price_status", PRICE_STATUSES), name="plc_price"),
        CheckConstraint(_status_check("quantity_status", QUANTITY_STATUSES), name="plc_quantity"),
        CheckConstraint(_status_check("unit_status", UNIT_STATUSES), name="plc_unit"),
        CheckConstraint(_status_check("tax_status", TAX_STATUSES), name="plc_tax"),
        {"mysql_engine": "InnoDB"},
    )

    request_item_id: Mapped[int] = mapped_column(
        ID_TYPE, ForeignKey("po_request_items.id", ondelete="CASCADE"), nullable=False
    )
    product_id: Mapped[int | None] = mapped_column(ID_TYPE, ForeignKey("products.id", ondelete="SET NULL"))
    product_match_status: Mapped[str] = mapped_column(String(24), nullable=False)
    # Product values are copied at check time, so master-data edits never change the results of decided requests.
    list_price: Mapped[Decimal | None] = mapped_column(mysql.DECIMAL(18, 4))
    discount_pct: Mapped[Decimal | None] = mapped_column(mysql.DECIMAL(5, 2))
    expected_unit_price: Mapped[Decimal | None] = mapped_column(mysql.DECIMAL(18, 4))
    price_status: Mapped[str] = mapped_column(String(24), nullable=False)
    shipper_size: Mapped[int | None] = mapped_column(UNSIGNED_INT)
    suggested_quantity: Mapped[Decimal | None] = mapped_column(mysql.DECIMAL(18, 3))
    quantity_status: Mapped[str] = mapped_column(String(24), nullable=False)
    # The PO line's unit compared with the product's unit. The check performs no conversion.
    unit_status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="NOT_CHECKED")
    expected_tax_rate: Mapped[Decimal | None] = mapped_column(mysql.DECIMAL(5, 2))
    tax_status: Mapped[str] = mapped_column(String(24), nullable=False, server_default="NOT_CHECKED")
    checked_at: Mapped[datetime] = mapped_column(UTC_DATETIME, nullable=False)
