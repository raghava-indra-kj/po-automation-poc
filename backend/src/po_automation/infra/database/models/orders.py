"""Draft PO requests and independently persisted accepted purchase orders."""

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import CHAR, JSON, CheckConstraint, ForeignKey, Index, String, Text, UniqueConstraint
from sqlalchemy.dialects import mysql
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ....core.currency import APP_CURRENCY
from ....core.request_references import generate_request_reference
from ..base import ID_TYPE, UNSIGNED_INT, UTC_DATETIME, Base, IdentifierMixin, TimestampsMixin
from .documents import SourceDocument


class POHeaderMixin:
    """The 20 fixed PO header fields shared by draft and accepted records."""

    po_number: Mapped[str | None] = mapped_column(String(100))
    po_date: Mapped[date | None]
    currency: Mapped[str] = mapped_column(
        CHAR(3).with_variant(mysql.CHAR(3, charset="ascii", collation="ascii_bin"), "mysql"),
        nullable=False,
        default=APP_CURRENCY,
        server_default=APP_CURRENCY,
    )
    buyer_name: Mapped[str | None] = mapped_column(String(255))
    buyer_address: Mapped[str | None] = mapped_column(Text)
    buyer_gstin: Mapped[str | None] = mapped_column(String(20))
    supplier_name: Mapped[str | None] = mapped_column(String(255))
    supplier_address: Mapped[str | None] = mapped_column(Text)
    supplier_gstin: Mapped[str | None] = mapped_column(String(20))
    bill_to_name: Mapped[str | None] = mapped_column(String(255))
    bill_to_address: Mapped[str | None] = mapped_column(Text)
    ship_to_name: Mapped[str | None] = mapped_column(String(255))
    ship_to_address: Mapped[str | None] = mapped_column(Text)
    # Calculated from the lines on every change; never typed in or copied from the PO.
    subtotal: Mapped[Decimal | None] = mapped_column(mysql.DECIMAL(18, 2))
    tax_amount: Mapped[Decimal | None] = mapped_column(mysql.DECIMAL(18, 2))
    grand_total: Mapped[Decimal | None] = mapped_column(mysql.DECIMAL(18, 2))
    requested_delivery_date: Mapped[date | None]
    delivery_instructions: Mapped[str | None] = mapped_column(Text)
    payment_terms: Mapped[str | None] = mapped_column(Text)
    notes: Mapped[str | None] = mapped_column(Text)


class POItemMixin:
    """The 9 fixed PO item fields shared by draft and accepted records."""

    line_number: Mapped[int] = mapped_column(UNSIGNED_INT, nullable=False)
    source_line_number: Mapped[str | None] = mapped_column(String(100))
    notes: Mapped[str | None] = mapped_column(Text)
    product_code: Mapped[str | None] = mapped_column(String(100))
    description: Mapped[str | None] = mapped_column(Text)
    hsn_code: Mapped[str | None] = mapped_column(String(20))
    quantity: Mapped[Decimal | None] = mapped_column(mysql.DECIMAL(18, 3))
    uom: Mapped[str | None] = mapped_column(String(40))
    unit_price: Mapped[Decimal | None] = mapped_column(mysql.DECIMAL(18, 4))
    tax_rate: Mapped[Decimal | None] = mapped_column(mysql.DECIMAL(7, 4))
    # Quantity times unit price, calculated; never typed in.
    line_amount: Mapped[Decimal | None] = mapped_column(mysql.DECIMAL(18, 2))


class PORequest(IdentifierMixin, POHeaderMixin, TimestampsMixin, Base):
    __tablename__ = "po_requests"
    __table_args__ = (
        UniqueConstraint("source_document_id", name="uq_pr_source_document"),
        UniqueConstraint("reference", name="uq_pr_reference"),
        Index("idx_pr_status_created", "status", "created_at"),
        Index("idx_pr_po_number", "po_number"),
        CheckConstraint(
            "status IN ('PROCESSING', 'PENDING_REVIEW', 'ACCEPTED', 'REJECTED', 'FAILED')", name="pr_status"
        ),
        CheckConstraint("currency = 'INR'", name="pr_currency"),
        {"mysql_engine": "InnoDB"},
    )

    reference: Mapped[str] = mapped_column(
        String(16).with_variant(mysql.VARCHAR(16, charset="ascii", collation="ascii_bin"), "mysql"),
        nullable=False,
        default=generate_request_reference,
    )
    source_document_id: Mapped[int] = mapped_column(
        ID_TYPE, ForeignKey("source_documents.id", ondelete="RESTRICT"), nullable=False
    )
    status: Mapped[str] = mapped_column(String(24), nullable=False, server_default="PROCESSING")
    sender_email: Mapped[str | None] = mapped_column(String(320))
    email_subject: Mapped[str | None] = mapped_column(String(500))
    extraction_warnings: Mapped[list[dict[str, object]] | None] = mapped_column(JSON)
    # The grand total printed on the PO, kept only to compare with the calculated total.
    printed_grand_total: Mapped[Decimal | None] = mapped_column(mysql.DECIMAL(18, 2))
    rejection_reason: Mapped[str | None] = mapped_column(Text)
    reviewed_at: Mapped[datetime | None] = mapped_column(UTC_DATETIME)
    # Links to the customer master; set by matching or by a reviewer action.
    customer_id: Mapped[int | None] = mapped_column(ID_TYPE, ForeignKey("customers.id", ondelete="RESTRICT"))
    ship_to_address_id: Mapped[int | None] = mapped_column(
        ID_TYPE, ForeignKey("customer_addresses.id", ondelete="RESTRICT")
    )

    source_document: Mapped[SourceDocument] = relationship(back_populates="request")
    items: Mapped[list[PORequestItem]] = relationship(back_populates="request", passive_deletes=True)
    purchase_order: Mapped[PurchaseOrder | None] = relationship(back_populates="source_request", uselist=False)


class PORequestItem(IdentifierMixin, POItemMixin, Base):
    __tablename__ = "po_request_items"
    __table_args__ = (
        UniqueConstraint("request_id", "line_number", name="uq_pri_line"),
        CheckConstraint("line_number > 0", name="pri_line"),
        {"mysql_engine": "InnoDB"},
    )

    request_id: Mapped[int] = mapped_column(ID_TYPE, ForeignKey("po_requests.id", ondelete="CASCADE"))
    # The amount printed on the PO line: evidence of which unit a quoted price applies to.
    printed_line_amount: Mapped[Decimal | None] = mapped_column(mysql.DECIMAL(18, 2))
    request: Mapped[PORequest] = relationship(back_populates="items")


class PurchaseOrder(IdentifierMixin, POHeaderMixin, TimestampsMixin, Base):
    __tablename__ = "purchase_orders"
    __table_args__ = (
        UniqueConstraint("source_request_id", name="uq_po_source_request"),
        Index("idx_po_number", "po_number"),
        Index("idx_po_date", "po_date"),
        Index("idx_po_accepted_at", "accepted_at"),
        CheckConstraint("currency = 'INR'", name="po_currency"),
        {"mysql_engine": "InnoDB"},
    )

    source_request_id: Mapped[int] = mapped_column(ID_TYPE, ForeignKey("po_requests.id", ondelete="RESTRICT"))
    po_number: Mapped[str] = mapped_column(String(100), nullable=False)
    po_date: Mapped[date] = mapped_column(nullable=False)
    buyer_name: Mapped[str] = mapped_column(String(255), nullable=False)
    supplier_name: Mapped[str] = mapped_column(String(255), nullable=False)
    subtotal: Mapped[Decimal] = mapped_column(mysql.DECIMAL(18, 2), nullable=False)
    tax_amount: Mapped[Decimal] = mapped_column(mysql.DECIMAL(18, 2), nullable=False)
    grand_total: Mapped[Decimal] = mapped_column(mysql.DECIMAL(18, 2), nullable=False)
    accepted_at: Mapped[datetime] = mapped_column(UTC_DATETIME, nullable=False)
    # Links to the customer master; copied from the request on acceptance, which requires both.
    customer_id: Mapped[int] = mapped_column(ID_TYPE, ForeignKey("customers.id", ondelete="RESTRICT"), nullable=False)
    ship_to_address_id: Mapped[int] = mapped_column(
        ID_TYPE, ForeignKey("customer_addresses.id", ondelete="RESTRICT"), nullable=False
    )

    source_request: Mapped[PORequest] = relationship(back_populates="purchase_order")
    items: Mapped[list[PurchaseOrderItem]] = relationship(back_populates="purchase_order", passive_deletes=True)


class PurchaseOrderItem(IdentifierMixin, POItemMixin, Base):
    __tablename__ = "purchase_order_items"
    __table_args__ = (
        UniqueConstraint("purchase_order_id", "line_number", name="uq_poi_line"),
        UniqueConstraint("id", "purchase_order_id", name="uq_poi_id_order"),
        Index("idx_poi_product", "product_id"),
        CheckConstraint("line_number > 0", name="poi_line"),
        CheckConstraint("quantity > 0", name="poi_quantity"),
        CheckConstraint(
            "(planning_uom IS NULL AND shipper_size_snapshot IS NULL AND packing_policy IS NULL) OR "
            "(planning_uom IS NOT NULL AND TRIM(planning_uom) <> '' AND "
            "shipper_size_snapshot IS NOT NULL AND shipper_size_snapshot >= 1 AND "
            "packing_policy IS NOT NULL AND packing_policy IN ('FULL_SHIPPERS', 'PARTIAL_ALLOWED'))",
            name="poi_packing_basis",
        ),
        {"mysql_engine": "InnoDB"},
    )

    purchase_order_id: Mapped[int] = mapped_column(ID_TYPE, ForeignKey("purchase_orders.id", ondelete="CASCADE"))
    # Copied from the line check on acceptance, which refuses lines without a matched product.
    product_id: Mapped[int] = mapped_column(ID_TYPE, ForeignKey("products.id", ondelete="RESTRICT"), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    quantity: Mapped[Decimal] = mapped_column(mysql.DECIMAL(18, 3), nullable=False)
    unit_price: Mapped[Decimal] = mapped_column(mysql.DECIMAL(18, 4), nullable=False)
    tax_rate: Mapped[Decimal] = mapped_column(mysql.DECIMAL(7, 4), nullable=False)
    line_amount: Mapped[Decimal] = mapped_column(mysql.DECIMAL(18, 2), nullable=False)
    # Older orders can lack a verified packing basis. Preserve it once established.
    planning_uom: Mapped[str | None] = mapped_column(String(40))
    shipper_size_snapshot: Mapped[int | None] = mapped_column(UNSIGNED_INT)
    packing_policy: Mapped[str | None] = mapped_column(
        String(24).with_variant(mysql.VARCHAR(24, charset="ascii", collation="ascii_bin"), "mysql")
    )
    purchase_order: Mapped[PurchaseOrder] = relationship(back_populates="items")
