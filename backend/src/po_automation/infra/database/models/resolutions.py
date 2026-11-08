"""Append-only log of the actions a reviewer took on flagged PO requests, per line or for the whole request."""

from sqlalchemy import JSON, CheckConstraint, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from ..base import ID_TYPE, UNSIGNED_INT, Base, CreatedAtMixin, IdentifierMixin

ISSUES = (
    "PRICE_MISMATCH",
    "MISSING_PO_PRICE",
    "NOT_SUPPLIED",
    "MISSING_CODE",
    "NOT_FULL_SHIPPERS",
    "BELOW_ONE_SHIPPER",
    "UNIT_MISMATCH",
    "MISSING_UNIT",
    "TAX_MISMATCH",
    "MISSING_PO_TAX",
    "NEW_CUSTOMER",
    "NEW_ADDRESS",
)
ACTIONS = (
    "USE_OUR_PRICE",
    "MAP_PRODUCT",
    "REMOVE_LINE",
    "APPLY_ROUNDED_QTY",
    "ROUND_UP_TO_ONE_SHIPPER",
    "KEEP_AS_ORDERED",
    "CONFIRM_CONVERSION",
    "USE_OUR_TAX_RATE",
    "USE_OUR_UNIT",
    "CONVERT_TO_OUR_UNIT",
    "LINK_CUSTOMER",
    "CREATE_CUSTOMER",
    "LINK_ADDRESS",
    "ADD_ADDRESS",
)
FIELDS = ("unit_price", "quantity", "product_code", "tax_rate", "uom", "customer", "ship_to_address")


def _in(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


class PoLineResolution(IdentifierMixin, CreatedAtMixin, Base):
    __tablename__ = "po_line_resolutions"
    __table_args__ = (
        Index("idx_plr_request_line", "request_id", "line_number"),
        CheckConstraint("line_number IS NULL OR line_number > 0", name="plr_line"),
        CheckConstraint(_in("issue", ISSUES), name="plr_issue"),
        CheckConstraint(_in("action", ACTIONS), name="plr_action"),
        CheckConstraint(f"field IS NULL OR {_in('field', FIELDS)}", name="plr_field"),
        {"mysql_engine": "InnoDB"},
    )

    request_id: Mapped[int] = mapped_column(ID_TYPE, ForeignKey("po_requests.id", ondelete="CASCADE"), nullable=False)
    # Copied rather than referenced, so the record survives when the line itself is removed.
    # Null for request-level issues such as a new customer.
    line_number: Mapped[int | None] = mapped_column(UNSIGNED_INT)
    issue: Mapped[str] = mapped_column(String(32), nullable=False)
    action: Mapped[str] = mapped_column(String(32), nullable=False)
    field: Mapped[str | None] = mapped_column(String(24))
    old_value: Mapped[str | None] = mapped_column(String(255))
    new_value: Mapped[str | None] = mapped_column(String(255))
    note: Mapped[str | None] = mapped_column(Text)
    unit_conversion: Mapped[dict[str, object] | None] = mapped_column(JSON(none_as_null=True))
