"""Camel-case review payloads and responses for the fixed PO structure."""

from datetime import date, datetime
from decimal import Decimal
from typing import Literal, Self

from pydantic import Field, field_validator, model_validator

from ...api.schema import ApiSchema
from ...core.currency import APP_CURRENCY
from ..contact.contracts import ContactDetails
from ..customers.contracts import Address, CustomerLink
from ..line_checks.contracts import LineCheck
from ..po_processing.contracts import ExtractedPO
from ..products.contracts import ProductInput
from ..resolutions.contracts import CustomerIssue, LineResolution

OrderSortColumn = Literal[
    "poNumber", "buyerName", "supplierName", "poDate", "createdAt", "requestedDeliveryDate", "itemCount", "grandTotal"
]
RequestSortColumn = Literal[
    "poNumber",
    "buyerName",
    "supplierName",
    "source",
    "receivedAt",
    "poDate",
    "grandTotal",
    "status",
    "requestedDeliveryDate",
]
SortDirection = Literal["asc", "desc"]


class POListFilters(ApiSchema):
    date_from: date | None = None
    date_to: date | None = None
    customer: str | None = None
    min_amount: Decimal | None = None
    max_amount: Decimal | None = None


class CustomerOption(ApiSchema):
    name: str


class CustomerList(ApiSchema):
    items: list[CustomerOption]
    page: int
    page_size: int
    total: int
    total_pages: int


class TextPatch(ApiSchema):
    name: str | None = Field(default=None, max_length=255)
    address: str | None = Field(default=None, max_length=500)

    @field_validator("name", "address")
    @classmethod
    def strip_text(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None


class PartyPatch(TextPatch):
    gstin: str | None = Field(default=None, max_length=20)

    @field_validator("gstin")
    @classmethod
    def strip_gstin(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None


class ReviewItem(ApiSchema):
    """A replacement draft item; missing optional fields become null. The line amount is calculated."""

    line_number: int = Field(ge=1, le=2_147_483_647)
    source_line_number: str | None = Field(default=None, max_length=100)
    notes: str | None = Field(default=None, max_length=10000)
    product_code: str | None = Field(default=None, max_length=100)
    description: str | None = Field(default=None, max_length=10000)
    hsn_code: str | None = Field(default=None, max_length=20)
    quantity: Decimal | None = Field(default=None, max_digits=18, decimal_places=3)
    uom: str | None = Field(default=None, max_length=40)
    unit_price: Decimal | None = Field(default=None, max_digits=18, decimal_places=4)
    tax_rate: Decimal | None = Field(default=None, ge=0, le=100, max_digits=7, decimal_places=4)
    # Read-only: the server calculates it. Accepted so a line read from a response can be sent back unchanged.
    line_amount: Decimal | None = Field(default=None, exclude=True)

    @field_validator("source_line_number", "product_code", "description", "hsn_code", "uom", "notes")
    @classmethod
    def strip_text(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None


class CreateLineProduct(ApiSchema):
    issue: Literal["MISSING_CODE", "NOT_SUPPLIED"]
    expected_product_code: str | None
    expected_description: str | None
    product: ProductInput


class ReviewPatch(ApiSchema):
    """Partial header changes; supplying items replaces the whole draft item list."""

    po_number: str | None = Field(default=None, max_length=100)
    po_date: date | None = None
    buyer: PartyPatch | None = None
    supplier: PartyPatch | None = None
    bill_to: TextPatch | None = None
    ship_to: TextPatch | None = None
    items: list[ReviewItem] | None = Field(default=None, max_length=500)
    requested_delivery_date: date | None = None
    delivery_instructions: str | None = Field(default=None, max_length=10000)
    payment_terms: str | None = Field(default=None, max_length=10000)
    notes: str | None = Field(default=None, max_length=10000)

    @field_validator("po_number", "delivery_instructions", "payment_terms", "notes")
    @classmethod
    def strip_text(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None

    @model_validator(mode="after")
    def validate_sections(self) -> Self:
        # An omitted section means no change. Explicit null must not silently wipe an entire section.
        for section in ("buyer", "supplier", "bill_to", "ship_to", "items"):
            if section in self.model_fields_set and getattr(self, section) is None:
                raise ValueError("Provide an object or list for the selected section, not null.")
        if self.items is not None:
            numbers = [item.line_number for item in self.items]
            if len(set(numbers)) != len(numbers):
                raise ValueError("Line numbers must be unique.")
        return self


class RejectBody(ApiSchema):
    reason: str = Field(min_length=1, max_length=1000)

    @field_validator("reason")
    @classmethod
    def meaningful_reason(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("A rejection reason is required.")
        return stripped


class DocumentInfo(ApiSchema):
    id: int
    source: str
    original_filename: str | None
    mime_type: str | None
    received_at: datetime


class ExtractionStatus(ApiSchema):
    job_id: int
    status: str
    attempt_count: int
    last_error_code: str | None
    last_error_message: str | None


class RequestSummary(ApiSchema):
    id: int
    reference: str
    po_number: str | None
    po_date: date | None
    buyer_name: str | None
    supplier_name: str | None
    grand_total: Decimal | None
    currency: Literal["INR"] = APP_CURRENCY
    status: str
    source: str
    document_id: int
    original_filename: str | None
    received_at: datetime
    created_at: datetime
    requested_delivery_date: date | None = None
    item_count: int


class RequestList(ApiSchema):
    items: list[RequestSummary]
    page: int
    page_size: int
    total: int
    total_pages: int


class RequestDetails(ApiSchema):
    contact_submission: ContactDetails | None = None
    id: int
    reference: str
    status: str
    document: DocumentInfo
    sender_email: str | None
    email_subject: str | None
    po: ExtractedPO
    # The grand total printed on the PO; the totals in `po` are calculated from the lines.
    printed_grand_total: Decimal | None = None
    # Image address of each line's matched product, by line number; lines without an image are left out.
    product_images: dict[int, str] = {}
    extraction_warnings: list[dict[str, str]]
    line_checks: list[LineCheck]
    resolutions: list[LineResolution]
    customer: CustomerLink | None
    ship_to_address: Address | None
    # NEW_CUSTOMER or NEW_ADDRESS while the request is not yet linked to the customer master.
    customer_issues: list[CustomerIssue]
    extraction: ExtractionStatus | None
    rejection_reason: str | None
    reviewed_at: datetime | None
    purchase_order_id: int | None
    created_at: datetime
    updated_at: datetime


class AcceptedOrder(ApiSchema):
    request_id: int
    purchase_order_id: int
    status: str
    accepted_at: datetime


class AcceptBody(ApiSchema):
    allow_duplicate: bool = Field(default=False, strict=True)


class DuplicateOrder(ApiSchema):
    id: int
    po_number: str
    customer_name: str
    accepted_at: datetime


class DuplicateCheckBody(ApiSchema):
    customer_name: str = Field(max_length=255)
    po_number: str = Field(max_length=100)

    @field_validator("customer_name", "po_number")
    @classmethod
    def strip_identity(cls, value: str) -> str:
        return value.strip()


class DuplicateCheckResult(ApiSchema):
    existing_order: DuplicateOrder | None


class RejectedRequest(ApiSchema):
    request_id: int
    status: str
    rejection_reason: str
    reviewed_at: datetime


class OrderDeliveryPlanSummary(ApiSchema):
    status: Literal["DRAFT", "CONFIRMED"]
    delivery_count: int = Field(ge=0)


class OrderSummary(ApiSchema):
    id: int
    source_request_id: int
    po_number: str
    po_date: date
    buyer_name: str
    supplier_name: str
    grand_total: Decimal | None
    currency: Literal["INR"] = APP_CURRENCY
    accepted_at: datetime
    created_at: datetime
    item_count: int
    requested_delivery_date: date | None = None
    payment_terms: str | None = None
    ship_to_name: str | None = None
    delivery_plan: OrderDeliveryPlanSummary | None = None


class OrderList(ApiSchema):
    items: list[OrderSummary]
    page: int
    page_size: int
    total: int
    total_pages: int


class OrderDetails(ApiSchema):
    contact_submission: ContactDetails | None = None
    id: int
    source_request_id: int
    source_request_reference: str
    po: ExtractedPO
    # Image address of each line's product, by line number; lines without an image are left out.
    product_images: dict[int, str] = {}
    accepted_at: datetime
    created_at: datetime
    updated_at: datetime
    # Reviewer actions on the source request's lines; the Excel export does not use them.
    resolutions: list[LineResolution] = []
    customer: CustomerLink | None = None
    ship_to_address: Address | None = None
    delivery_plan: OrderDeliveryPlanSummary | None = None
