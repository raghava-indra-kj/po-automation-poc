"""Delivery plans and allocations against accepted purchase order lines."""

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import CheckConstraint, ForeignKey, ForeignKeyConstraint, Index, String, Text, UniqueConstraint, text
from sqlalchemy.dialects import mysql
from sqlalchemy.orm import Mapped, mapped_column

from ..base import ID_TYPE, UNSIGNED_INT, UTC_DATETIME, Base, IdentifierMixin, TimestampsMixin


class DeliveryPlan(IdentifierMixin, TimestampsMixin, Base):
    __tablename__ = "delivery_plans"
    __table_args__ = (
        UniqueConstraint("purchase_order_id", name="uq_dp_order"),
        UniqueConstraint("id", "purchase_order_id", name="uq_dp_id_order"),
        CheckConstraint("revision >= 1", name="dp_revision"),
        CheckConstraint(
            "(status = 'DRAFT' AND confirmed_at IS NULL) OR (status = 'CONFIRMED' AND confirmed_at IS NOT NULL)",
            name="dp_confirmation",
        ),
        {"mysql_engine": "InnoDB"},
    )

    purchase_order_id: Mapped[int] = mapped_column(ID_TYPE, ForeignKey("purchase_orders.id", ondelete="RESTRICT"))
    status: Mapped[str] = mapped_column(
        String(16).with_variant(mysql.VARCHAR(16, charset="ascii", collation="ascii_bin"), "mysql"),
        server_default="DRAFT",
    )
    split_reason: Mapped[str | None] = mapped_column(Text)
    revision: Mapped[int] = mapped_column(UNSIGNED_INT, server_default=text("1"))
    confirmed_at: Mapped[datetime | None] = mapped_column(UTC_DATETIME)


class PlannedDelivery(IdentifierMixin, TimestampsMixin, Base):
    __tablename__ = "planned_deliveries"
    __table_args__ = (
        UniqueConstraint("plan_id", "sequence_no", name="uq_pd_plan_sequence"),
        UniqueConstraint("id", "purchase_order_id", name="uq_pd_id_order"),
        ForeignKeyConstraint(
            ["plan_id", "purchase_order_id"],
            ["delivery_plans.id", "delivery_plans.purchase_order_id"],
            name="fk_pd_plan_order",
            ondelete="RESTRICT",
        ),
        Index("idx_pd_order", "purchase_order_id"),
        CheckConstraint("sequence_no > 0", name="pd_sequence"),
        {"mysql_engine": "InnoDB"},
    )

    plan_id: Mapped[int] = mapped_column(ID_TYPE)
    purchase_order_id: Mapped[int] = mapped_column(ID_TYPE)
    sequence_no: Mapped[int] = mapped_column(UNSIGNED_INT)
    planned_delivery_date: Mapped[date | None]
    notes: Mapped[str | None] = mapped_column(Text)


class PlannedDeliveryItem(IdentifierMixin, TimestampsMixin, Base):
    __tablename__ = "planned_delivery_items"
    __table_args__ = (
        UniqueConstraint("planned_delivery_id", "purchase_order_item_id", name="uq_pdi_delivery_item"),
        ForeignKeyConstraint(
            ["planned_delivery_id", "purchase_order_id"],
            ["planned_deliveries.id", "planned_deliveries.purchase_order_id"],
            name="fk_pdi_delivery_order",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["purchase_order_item_id", "purchase_order_id"],
            ["purchase_order_items.id", "purchase_order_items.purchase_order_id"],
            name="fk_pdi_item_order",
            ondelete="RESTRICT",
        ),
        Index("idx_pdi_order", "purchase_order_id"),
        CheckConstraint("quantity > 0", name="pdi_quantity"),
        {"mysql_engine": "InnoDB"},
    )

    planned_delivery_id: Mapped[int] = mapped_column(ID_TYPE)
    purchase_order_id: Mapped[int] = mapped_column(ID_TYPE)
    purchase_order_item_id: Mapped[int] = mapped_column(ID_TYPE)
    quantity: Mapped[Decimal] = mapped_column(mysql.DECIMAL(18, 3))
