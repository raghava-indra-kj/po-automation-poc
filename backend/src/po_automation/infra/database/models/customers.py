"""Customer master: the companies that send purchase orders, and their delivery addresses."""

from sqlalchemy import Boolean, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from ..base import ID_TYPE, Base, IdentifierMixin, TimestampsMixin


class Customer(IdentifierMixin, TimestampsMixin, Base):
    __tablename__ = "customers"
    __table_args__ = (
        UniqueConstraint("gstin", name="uq_cust_gstin"),
        UniqueConstraint("contact_email", name="uq_cust_contact_email"),
        {"mysql_engine": "InnoDB"},
    )

    name: Mapped[str] = mapped_column(String(255), nullable=False)
    # Stored trimmed and upper-case; matched against the PO's buyer GSTIN.
    gstin: Mapped[str | None] = mapped_column(String(20))
    # Stored lower-case; matched against the email address the PO came from.
    contact_email: Mapped[str | None] = mapped_column(String(320))


class CustomerAddress(IdentifierMixin, TimestampsMixin, Base):
    __tablename__ = "customer_addresses"
    __table_args__ = ({"mysql_engine": "InnoDB"},)

    customer_id: Mapped[int] = mapped_column(ID_TYPE, ForeignKey("customers.id", ondelete="CASCADE"), nullable=False)
    name: Mapped[str | None] = mapped_column(String(255))
    address: Mapped[str] = mapped_column(Text, nullable=False)
    city: Mapped[str | None] = mapped_column(String(100))
    # Used later to plan shipments by area.
    region: Mapped[str | None] = mapped_column(String(100))
    postal_code: Mapped[str | None] = mapped_column(String(20))
    # At most one default per customer, enforced by the application.
    is_default: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="0")
