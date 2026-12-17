"""Transaction-safe Request review and immutable accepted Purchase Order snapshots."""

from collections import defaultdict
from collections.abc import Generator
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.sql.elements import ColumnElement

from ...api.errors import ApiException
from ...api.schema import ApiSchema
from ...infra.database.models.customers import Customer, CustomerAddress
from ...infra.database.models.delivery_plans import DeliveryPlan, PlannedDelivery
from ...infra.database.models.documents import SourceDocument
from ...infra.database.models.line_checks import PoLineCheck
from ...infra.database.models.orders import PORequest, PORequestItem, PurchaseOrder, PurchaseOrderItem
from ...infra.database.models.processing import ProcessingJob
from ...infra.database.models.products import Product
from ..contact.service import submission_details
from ..customers.contracts import Address, CustomerLink
from ..customers.matching import customer_issues, link_request
from ..customers.service import address_dto
from ..documents.storage import LocalDocumentStorage
from ..emails.service import CustomerEmails
from ..line_checks.contracts import LineCheck
from ..line_checks.service import load_line_checks, refresh_line_checks, refresh_pending_line_checks
from ..po_processing.contracts import (
    PO_HEADER_COLUMNS,
    PO_ITEM_COLUMNS,
    ExtractedPO,
    extraction_warnings,
)
from ..processing.service import utc_database_now
from ..products.images import product_image_url
from ..products.service import ProductService
from ..resolutions.contracts import CustomerResolutionBody, ProductMatchApplyBody, ResolutionBody
from ..resolutions.service import (
    apply_customer_resolution,
    apply_resolution,
    guard_flagged_edits,
    load_resolutions,
)
from .amounts import recalculate_request
from .contracts import (
    AcceptedOrder,
    CreateLineProduct,
    CustomerList,
    CustomerOption,
    DocumentInfo,
    DuplicateCheckResult,
    DuplicateOrder,
    ExtractionStatus,
    OrderDeliveryPlanSummary,
    OrderDetails,
    OrderList,
    OrderSummary,
    POListFilters,
    RejectBody,
    RejectedRequest,
    RequestDetails,
    RequestList,
    RequestSummary,
    ReviewPatch,
)
from .excel_export import validate_export_size

EXPORT_BATCH_SIZE = 100


class PurchaseOrderService:
    """Keep Request edits and accept/reject operations in short database transactions."""

    def __init__(
        self, factory: sessionmaker[Session], storage: LocalDocumentStorage, *, emails: CustomerEmails | None = None
    ) -> None:
        self.factory = factory
        self.storage = storage
        self.emails = emails

    @staticmethod
    def _list_conditions(
        header: type[PORequest] | type[PurchaseOrder], filters: POListFilters | None
    ) -> list[ColumnElement[bool]]:
        conditions = []
        if filters is None:
            return conditions
        if filters.date_from is not None:
            conditions.append(header.po_date >= filters.date_from)
        if filters.date_to is not None:
            conditions.append(header.po_date <= filters.date_to)
        if filters.customer:
            conditions.append(func.lower(func.trim(header.buyer_name)) == filters.customer.lower())
        if filters.min_amount is not None:
            conditions.append(header.grand_total >= filters.min_amount)
        if filters.max_amount is not None:
            conditions.append(header.grand_total <= filters.max_amount)
        return conditions

    def lookup_customers(self, *, scope: str, search: str | None, page: int, page_size: int) -> CustomerList:
        header = PORequest if scope == "requests" else PurchaseOrder
        name = func.trim(header.buyer_name)
        conditions = [header.buyer_name.is_not(None), name != ""]
        if search and search.strip():
            escaped = search.strip().replace("\\", "\\\\").replace("%", r"\%").replace("_", r"\_")
            conditions.append(name.ilike(f"%{escaped}%", escape="\\"))
        distinct = select(func.min(name).label("name")).where(*conditions).group_by(func.lower(name)).subquery()
        with self.factory() as session:
            total = session.scalar(select(func.count()).select_from(distinct)) or 0
            names = session.scalars(
                select(distinct.c.name)
                .order_by(func.lower(distinct.c.name), distinct.c.name)
                .offset((page - 1) * page_size)
                .limit(page_size)
            ).all()
            return self._dto(
                CustomerList,
                items=[self._dto(CustomerOption, name=name) for name in names],
                page=page,
                page_size=page_size,
                total=total,
                total_pages=(total + page_size - 1) // page_size,
            )

    @staticmethod
    def _dto[T: ApiSchema](schema: type[T], **data: object) -> T:
        return schema.model_validate(data, by_name=True)

    @staticmethod
    def _timestamp(value: datetime | None) -> datetime | None:
        return value.replace(tzinfo=UTC) if value is not None else None

    @staticmethod
    def _not_found(entity: str) -> ApiException:
        return ApiException(404, "Not found", f"{entity} was not found.", "orders.not_found")

    def _request(self, session: Session, identifier: int | str, *, lock: bool = False) -> PORequest:
        # Retain existing numeric API links, while all newly generated links use the public reference.
        condition = (
            PORequest.id == int(identifier)
            if isinstance(identifier, int) or identifier.isdecimal()
            else PORequest.reference == identifier
        )
        query = select(PORequest).where(condition)
        request = session.scalar(query.with_for_update() if lock else query)
        if request is None:
            raise self._not_found("Request")
        return request

    @staticmethod
    def _editable(request: PORequest) -> None:
        if request.status != "PENDING_REVIEW":
            raise ApiException(
                409, "Request not editable", "Only Requests pending review can be changed.", "requests.not_editable"
            )

    def _refresh_warnings(self, session: Session, request: PORequest) -> None:
        po = self._po_data(request, self._draft_items(session, request.id))
        request.extraction_warnings = extraction_warnings(
            po, printed_grand_total=request.printed_grand_total, calculated_grand_total=request.grand_total
        )

    @staticmethod
    def _po_data(
        header: PORequest | PurchaseOrder, items: list[PORequestItem] | list[PurchaseOrderItem]
    ) -> ExtractedPO:
        """Build one canonical business contract from stored fields without modifying them."""
        return ExtractedPO.model_validate(
            {
                "po_number": header.po_number,
                "po_date": header.po_date,
                "currency": header.currency,
                "buyer": {
                    "name": header.buyer_name,
                    "address": header.buyer_address,
                    "gstin": header.buyer_gstin,
                },
                "supplier": {
                    "name": header.supplier_name,
                    "address": header.supplier_address,
                    "gstin": header.supplier_gstin,
                },
                "bill_to": {"name": header.bill_to_name, "address": header.bill_to_address},
                "ship_to": {"name": header.ship_to_name, "address": header.ship_to_address},
                "totals": {
                    "subtotal": header.subtotal,
                    "tax_amount": header.tax_amount,
                    "grand_total": header.grand_total,
                },
                "items": [
                    {column: getattr(item, column) for column in PO_ITEM_COLUMNS}
                    for item in sorted(items, key=lambda row: row.line_number)
                ],
                "requested_delivery_date": header.requested_delivery_date,
                "delivery_instructions": header.delivery_instructions,
                "payment_terms": header.payment_terms,
                "notes": header.notes,
            },
            by_name=True,
        )

    @staticmethod
    def _request_images(session: Session, request_id: int) -> dict[int, str]:
        """Lines of a request take the image of the product their saved check matched."""
        rows = session.execute(
            select(PORequestItem.line_number, Product.id, Product.image_file, Product.image_url)
            .join(PoLineCheck, PoLineCheck.request_item_id == PORequestItem.id)
            .join(Product, Product.id == PoLineCheck.product_id)
            .where(PORequestItem.request_id == request_id)
        )
        return {
            line: url
            for line, product_id, image, remote in rows
            if (url := product_image_url(product_id, image, remote))
        }

    @staticmethod
    def _order_images(session: Session, order_id: int) -> dict[int, str]:
        rows = session.execute(
            select(PurchaseOrderItem.line_number, Product.id, Product.image_file, Product.image_url)
            .join(Product, Product.id == PurchaseOrderItem.product_id)
            .where(PurchaseOrderItem.purchase_order_id == order_id)
        )
        return {
            line: url
            for line, product_id, image, remote in rows
            if (url := product_image_url(product_id, image, remote))
        }

    @staticmethod
    def _draft_items(session: Session, request_id: int) -> list[PORequestItem]:
        return list(
            session.scalars(
                select(PORequestItem).where(PORequestItem.request_id == request_id).order_by(PORequestItem.line_number)
            )
        )

    @staticmethod
    def _order_items(session: Session, order_id: int) -> list[PurchaseOrderItem]:
        return list(
            session.scalars(
                select(PurchaseOrderItem)
                .where(PurchaseOrderItem.purchase_order_id == order_id)
                .order_by(PurchaseOrderItem.line_number)
            )
        )

    def list_requests(
        self,
        *,
        page: int,
        page_size: int,
        status: str | None,
        source: str | None,
        search: str | None,
        sort_by: str | None = None,
        sort_direction: str = "asc",
        filters: POListFilters | None = None,
    ) -> RequestList:
        with self.factory() as session:
            conditions = self._list_conditions(PORequest, filters)
            if status is not None:
                conditions.append(PORequest.status == status)
            if source is not None:
                conditions.append(SourceDocument.source == source)
            if search:
                escaped = search.replace("\\", "\\\\").replace("%", r"\%").replace("_", r"\_")
                pattern = f"%{escaped}%"
                conditions.append(
                    or_(
                        PORequest.reference.ilike(pattern, escape="\\"),
                        PORequest.po_number.ilike(pattern, escape="\\"),
                        PORequest.buyer_name.ilike(pattern, escape="\\"),
                        PORequest.supplier_name.ilike(pattern, escape="\\"),
                        SourceDocument.original_filename.ilike(pattern, escape="\\"),
                    )
                )
            base = (
                select(PORequest.id)
                .join(SourceDocument, PORequest.source_document_id == SourceDocument.id)
                .where(*conditions)
            )
            total = session.scalar(select(func.count()).select_from(base.subquery())) or 0
            sort_columns = {
                "poNumber": PORequest.po_number,
                "buyerName": PORequest.buyer_name,
                "supplierName": PORequest.supplier_name,
                "source": SourceDocument.source,
                "receivedAt": SourceDocument.received_at,
                "requestedDeliveryDate": PORequest.requested_delivery_date,
                "poDate": PORequest.po_date,
                "grandTotal": PORequest.grand_total,
                "status": PORequest.status,
            }
            column = sort_columns.get(sort_by)
            ordering = (
                [
                    column.is_(None).asc(),
                    column.desc() if sort_direction == "desc" else column.asc(),
                    PORequest.id.asc(),
                ]
                if column is not None
                else [SourceDocument.received_at.desc(), PORequest.id.desc()]
            )
            rows = session.execute(
                select(
                    PORequest,
                    SourceDocument,
                    select(func.count(PORequestItem.id))
                    .where(PORequestItem.request_id == PORequest.id)
                    .correlate(PORequest)
                    .scalar_subquery(),
                )
                .join(SourceDocument, PORequest.source_document_id == SourceDocument.id)
                .where(*conditions)
                .order_by(*ordering)
                .offset((page - 1) * page_size)
                .limit(page_size)
            ).all()
            entries = [
                self._dto(
                    RequestSummary,
                    id=request.id,
                    reference=request.reference,
                    po_number=request.po_number,
                    po_date=request.po_date,
                    requested_delivery_date=request.requested_delivery_date,
                    buyer_name=request.buyer_name,
                    supplier_name=request.supplier_name,
                    grand_total=request.grand_total,
                    currency=request.currency,
                    status=request.status,
                    source=document.source,
                    document_id=document.id,
                    original_filename=document.original_filename,
                    received_at=self._timestamp(document.received_at),
                    created_at=self._timestamp(request.created_at),
                    item_count=count,
                )
                for request, document, count in rows
            ]
        return self._dto(
            RequestList,
            items=entries,
            page=page,
            page_size=page_size,
            total=total,
            total_pages=(total + page_size - 1) // page_size,
        )

    def get_request(self, request_id: int | str) -> RequestDetails:
        with self.factory() as session:
            request = self._request(session, request_id)
            document = session.get(SourceDocument, request.source_document_id)
            if document is None:
                raise RuntimeError("Referenced Request document is missing.")
            items = self._draft_items(session, request.id)
            po = self._po_data(request, items)
            customer, ship_to_address = self._customer_links(session, request.customer_id, request.ship_to_address_id)
            extract_job = session.scalar(
                select(ProcessingJob).where(
                    ProcessingJob.source_document_id == document.id,
                    ProcessingJob.stage == "EXTRACT",
                )
            )
            order_id = session.scalar(select(PurchaseOrder.id).where(PurchaseOrder.source_request_id == request.id))
            if extract_job is None and document.source == "CONTACT_FORM":
                extract_job = session.scalar(
                    select(ProcessingJob).where(
                        ProcessingJob.source_document_id == document.id, ProcessingJob.stage == "IDENTIFY"
                    )
                )
            return self._dto(
                RequestDetails,
                contact_submission=submission_details(session, document.id),
                id=request.id,
                reference=request.reference,
                status=request.status,
                document=self._dto(
                    DocumentInfo,
                    id=document.id,
                    source=document.source,
                    original_filename=document.original_filename,
                    mime_type=document.mime_type,
                    received_at=self._timestamp(document.received_at),
                ),
                po=po,
                printed_grand_total=request.printed_grand_total,
                product_images=self._request_images(session, request.id),
                sender_email=request.sender_email,
                email_subject=request.email_subject,
                extraction_warnings=request.extraction_warnings or [],
                line_checks=load_line_checks(session, request.id),
                resolutions=load_resolutions(session, request.id),
                customer=customer,
                ship_to_address=ship_to_address,
                customer_issues=customer_issues(request),
                extraction=(
                    self._dto(
                        ExtractionStatus,
                        job_id=extract_job.id,
                        status=extract_job.status,
                        attempt_count=extract_job.attempt_count,
                        last_error_code=extract_job.last_error_code,
                        last_error_message=extract_job.last_error_message,
                    )
                    if extract_job is not None
                    else None
                ),
                rejection_reason=request.rejection_reason,
                reviewed_at=self._timestamp(request.reviewed_at),
                purchase_order_id=order_id,
                created_at=self._timestamp(request.created_at),
                updated_at=self._timestamp(request.updated_at),
            )

    def update_request(self, request_id: int | str, patch: ReviewPatch) -> RequestDetails:
        updates = patch.model_dump(exclude_unset=True, by_alias=False)
        if not updates:
            raise ApiException(422, "Empty update", "Provide at least one field to update.", "requests.empty_update")
        with self.factory.begin() as session:
            request = self._request(session, request_id, lock=True)
            self._editable(request)

            for name in (
                "po_number",
                "po_date",
                "requested_delivery_date",
                "delivery_instructions",
                "payment_terms",
                "notes",
            ):
                if name in updates:
                    setattr(request, name, updates[name])
            for section, prefix in (
                ("buyer", "buyer"),
                ("supplier", "supplier"),
                ("bill_to", "bill_to"),
                ("ship_to", "ship_to"),
            ):
                if section in updates:
                    for name, value in updates[section].items():
                        setattr(request, f"{prefix}_{name}", value)
            if "items" in updates:
                guard_flagged_edits(session, request.id, updates["items"])
                session.execute(delete(PORequestItem).where(PORequestItem.request_id == request.id))
                session.flush()
                session.add_all(PORequestItem(request_id=request.id, **item) for item in updates["items"])
                session.flush()
                # Saved lines are re-checked against the current product master.
                refresh_line_checks(session, request.id, now=utc_database_now())
            # Corrected buyer or ship-to details may now match the customer master; existing links are kept.
            link_request(session, request)
            recalculate_request(session, request)
            self._refresh_warnings(session, request)
        return self.get_request(request_id)

    def resolve_line(self, request_id: int | str, line_number: int, body: ResolutionBody) -> RequestDetails:
        """Apply one recorded reviewer action to a flagged line."""
        with self.factory.begin() as session:
            request = self._request(session, request_id, lock=True)
            self._editable(request)
            apply_resolution(session, request.id, line_number, body, now=utc_database_now())
            recalculate_request(session, request)
            self._refresh_warnings(session, request)
        return self.get_request(request_id)

    def create_line_product(self, request_id: int | str, line_number: int, body: CreateLineProduct) -> RequestDetails:
        """Create and map a product atomically, with stale-line and duplicate protection."""
        products = ProductService(self.factory)
        try:
            with self.factory.begin() as session:
                request = self._request(session, request_id, lock=True)
                self._editable(request)
                line = session.scalar(
                    select(PORequestItem)
                    .where(PORequestItem.request_id == request.id, PORequestItem.line_number == line_number)
                    .with_for_update()
                )
                if (
                    line is None
                    or line.product_code != body.expected_product_code
                    or line.description != body.expected_description
                ):
                    raise ApiException(
                        409, "Line changed", "Refresh the request and review the line again.", "requests.line_changed"
                    )
                product = products.create_in_session(session, body.product)
                apply_resolution(
                    session,
                    request.id,
                    line_number,
                    ResolutionBody.model_validate({"issue": body.issue, "action": "MAP_PRODUCT", "productId": product.id}),
                    now=utc_database_now(),
                )
                refresh_pending_line_checks(session, [product.sku], now=utc_database_now())
                recalculate_request(session, request)
                self._refresh_warnings(session, request)
        except IntegrityError as exc:
            raise products._duplicate_sku() from exc
        return self.get_request(request_id)

    def apply_product_matches(self, request_id: int | str, body: ProductMatchApplyBody) -> RequestDetails:
        """Apply the reviewed mappings as one transaction, rejecting stale lines or products."""
        with self.factory.begin() as session:
            request = self._request(session, request_id, lock=True)
            self._editable(request)
            line_numbers = [match.line_number for match in body.matches]
            items = {
                item.line_number: item
                for item in session.scalars(
                    select(PORequestItem)
                    .where(PORequestItem.request_id == request.id, PORequestItem.line_number.in_(line_numbers))
                    .with_for_update()
                )
            }
            products = {
                product.id: product
                for product in session.scalars(
                    select(Product)
                    .where(Product.id.in_([match.product_id for match in body.matches]))
                    .with_for_update()
                )
            }
            checks = {check.line_number: check for check in load_line_checks(session, request.id)}
            for match in body.matches:
                item = items.get(match.line_number)
                product = products.get(match.product_id)
                check = checks.get(match.line_number)
                if (
                    item is None
                    or product is None
                    or item.product_code != match.expected_product_code
                    or item.description != match.expected_description
                    or product.sku != match.expected_product_sku
                    or product.name != match.expected_product_name
                    or check is None
                    or not any(issue in check.issues for issue in ("NOT_SUPPLIED", "MISSING_CODE"))
                ):
                    raise ApiException(
                        409,
                        "Product match changed",
                        "An order line or product changed. Refresh the request and find matches again.",
                        "requests.product_matches_changed",
                    )
            now = utc_database_now()
            for match in body.matches:
                issue = next(
                    issue for issue in checks[match.line_number].issues if issue in ("NOT_SUPPLIED", "MISSING_CODE")
                )
                resolution = ResolutionBody.model_validate(
                    {"issue": issue, "action": "MAP_PRODUCT", "product_id": match.product_id}, by_name=True
                )
                apply_resolution(session, request.id, match.line_number, resolution, now=now)
            recalculate_request(session, request)
            self._refresh_warnings(session, request)
        return self.get_request(request_id)

    def resolve_customer(self, request_id: int | str, body: CustomerResolutionBody) -> RequestDetails:
        """Link or create the request's customer or delivery address, recorded as a resolution."""
        with self.factory.begin() as session:
            request = self._request(session, request_id, lock=True)
            self._editable(request)
            apply_customer_resolution(session, request, body, now=utc_database_now())
        return self.get_request(request_id)

    @staticmethod
    def _customer_links(
        session: Session, customer_id: int | None, address_id: int | None
    ) -> tuple[CustomerLink | None, Address | None]:
        customer = session.get(Customer, customer_id) if customer_id is not None else None
        address = session.get(CustomerAddress, address_id) if address_id is not None else None
        return (
            CustomerLink.model_validate(
                {"id": customer.id, "name": customer.name, "gstin": customer.gstin}, by_name=True
            )
            if customer is not None
            else None,
            address_dto(address) if address is not None else None,
        )

    @staticmethod
    def _acceptance_issues(request: PORequest, items: list[PORequestItem]) -> list[str]:
        issues = []
        if not request.po_number or not request.po_number.strip():
            issues.append("poNumber")
        if request.po_date is None:
            issues.append("poDate")
        if not request.buyer_name or not request.buyer_name.strip():
            issues.append("buyer.name")
        if not request.supplier_name or not request.supplier_name.strip():
            issues.append("supplier.name")
        if not items:
            issues.append("items")
        for index, item in enumerate(items):
            if not item.description or not item.description.strip():
                issues.append(f"items[{index}].description")
            if item.quantity is None or item.quantity <= 0:
                issues.append(f"items[{index}].quantity")
            # Everything an amount is calculated from must be on the line.
            if not item.product_code or not item.product_code.strip():
                issues.append(f"items[{index}].productCode")
            if not item.uom or not item.uom.strip():
                issues.append(f"items[{index}].uom")
            if item.unit_price is None:
                issues.append(f"items[{index}].unitPrice")
            if item.tax_rate is None:
                issues.append(f"items[{index}].taxRate")
        return issues

    def _matching_order(
        self, session: Session, request_id: int, *, customer_name: str, po_number: str
    ) -> DuplicateOrder | None:
        customer_name = customer_name.strip().lower()
        po_number = po_number.strip().lower()
        if not customer_name or not po_number:
            return None
        existing = session.scalar(
            select(PurchaseOrder)
            .where(
                PurchaseOrder.source_request_id != request_id,
                func.lower(func.trim(PurchaseOrder.po_number)) == po_number,
                func.lower(func.trim(PurchaseOrder.buyer_name)) == customer_name,
            )
            .order_by(PurchaseOrder.accepted_at.desc(), PurchaseOrder.id.desc())
            .limit(1)
        )
        if existing is None:
            return None
        return self._dto(
            DuplicateOrder,
            id=existing.id,
            po_number=existing.po_number,
            customer_name=existing.buyer_name,
            accepted_at=self._timestamp(existing.accepted_at),
        )

    def check_request_duplicate(
        self, request_id: int | str, *, customer_name: str, po_number: str
    ) -> DuplicateCheckResult:
        """Check the current form identity without saving any draft fields."""
        with self.factory() as session:
            request = self._request(session, request_id)
            return self._dto(
                DuplicateCheckResult,
                existing_order=self._matching_order(
                    session, request.id, customer_name=customer_name, po_number=po_number
                ),
            )

    def accept_request(self, request_id: int | str, *, allow_duplicate: bool = False) -> AcceptedOrder:
        with self.factory.begin() as session:
            request = self._request(session, request_id, lock=True)
            if request.status == "ACCEPTED":
                # Safe HTTP retry after a lost response: return the already committed PO.
                order = session.scalar(select(PurchaseOrder).where(PurchaseOrder.source_request_id == request.id))
                if order is None:
                    raise RuntimeError("Accepted Request has no confirmed Purchase Order.")
                return self._dto(
                    AcceptedOrder,
                    request_id=request.id,
                    purchase_order_id=order.id,
                    status="ACCEPTED",
                    accepted_at=self._timestamp(order.accepted_at),
                )
            self._editable(request)
            recalculate_request(session, request)
            items = self._draft_items(session, request.id)
            issues = self._acceptance_issues(request, items)
            if issues:
                raise ApiException(
                    422,
                    "PO validation failed",
                    "Complete the required PO fields and valid line items before acceptance.",
                    "requests.invalid_po",
                )
            # Decide on the current product master, not on results saved before it changed.
            refresh_line_checks(session, request.id, now=utc_database_now())
            checks = load_line_checks(session, request.id)
            blocking = sum(len(check.open_issues) for check in checks) + len(customer_issues(request))
            if not blocking:
                return self._confirm_order(session, request, items, checks, allow_duplicate=allow_duplicate)
        # Raised after the transaction so the fresh checks are kept and the review screen shows what blocks.
        raise ApiException(
            422,
            "Unresolved issues",
            f"Resolve the {blocking} blocking issue(s) before accepting this PO.",
            "requests.unresolved_issues",
            data={"blockingIssues": blocking},
        )

    def _confirm_order(
        self,
        session: Session,
        request: PORequest,
        items: list[PORequestItem],
        checks: list[LineCheck],
        *,
        allow_duplicate: bool,
    ) -> AcceptedOrder:
        if not allow_duplicate:
            existing = self._matching_order(
                session, request.id, customer_name=request.buyer_name, po_number=request.po_number
            )
            if existing is not None:
                raise ApiException(
                    409,
                    "Purchase Order Already Exists",
                    "A purchase order with this PO number already exists for this customer.",
                    "orders.duplicate_po",
                    data=existing.model_dump(mode="json", by_alias=True),
                )
        now = utc_database_now()
        header = {name: getattr(request, name) for name in PO_HEADER_COLUMNS}
        # A blank PO ship-to can be linked to a default address during review. Freeze it at acceptance.
        if not (request.ship_to_address or "").strip():
            destination = session.get(CustomerAddress, request.ship_to_address_id)
            if destination is not None:
                header.update(ship_to_name=destination.name, ship_to_address=destination.address)
        order = PurchaseOrder(
            source_request_id=request.id,
            accepted_at=now,
            customer_id=request.customer_id,
            ship_to_address_id=request.ship_to_address_id,
            **header,
        )
        session.add(order)
        session.flush()
        # No blocking issues means every line matched a product.
        checks_by_line = {check.line_number: check for check in checks}
        for item in items:
            check = checks_by_line[item.line_number]
            packing = self._accepted_packing_snapshot(check)
            line = {name: getattr(item, name) for name in PO_ITEM_COLUMNS}
            line["uom"] = packing["planning_uom"]
            session.add(
                PurchaseOrderItem(
                    purchase_order_id=order.id,
                    product_id=check.product_id,
                    **packing,
                    **line,
                )
            )
        request.status = "ACCEPTED"
        request.reviewed_at = now
        if self.emails is not None:
            self.emails.queue_decision(session, request)
        return self._dto(
            AcceptedOrder,
            request_id=request.id,
            purchase_order_id=order.id,
            status="ACCEPTED",
            accepted_at=self._timestamp(now),
        )

    @staticmethod
    def _accepted_packing_snapshot(check: LineCheck) -> dict[str, str | int]:
        """Capture known packing terms, using only decisions present before acceptance."""
        unit = (check.product_uom or "").strip()
        if not unit or check.shipper_size is None:
            raise ApiException(
                422,
                "Incomplete product packing details",
                f"Set the product unit and shipper size for line {check.line_number} before accepting this PO.",
                "requests.missing_product_packing",
            )
        policy = "PARTIAL_ALLOWED" if check.quantity_status in check.kept_issues else "FULL_SHIPPERS"
        return {"planning_uom": unit, "shipper_size_snapshot": check.shipper_size, "packing_policy": policy}

    def reject_request(self, request_id: int | str, body: RejectBody) -> RejectedRequest:
        with self.factory.begin() as session:
            request = self._request(session, request_id, lock=True)
            self._editable(request)
            now = utc_database_now()
            request.status = "REJECTED"
            request.rejection_reason = body.reason
            request.reviewed_at = now
            if self.emails is not None:
                self.emails.queue_decision(session, request)
            result = self._dto(
                RejectedRequest,
                request_id=request.id,
                status=request.status,
                rejection_reason=request.rejection_reason,
                reviewed_at=self._timestamp(now),
            )
        return result

    def _delivery_plan_summaries(self, session: Session, order_ids: list[int]) -> dict[int, OrderDeliveryPlanSummary]:
        """Fetch plan statuses and counts for the current page in one query."""
        if not order_ids:
            return {}
        plans = session.execute(
            select(DeliveryPlan.purchase_order_id, DeliveryPlan.status, func.count(PlannedDelivery.id))
            .outerjoin(PlannedDelivery, PlannedDelivery.plan_id == DeliveryPlan.id)
            .where(DeliveryPlan.purchase_order_id.in_(order_ids))
            .group_by(DeliveryPlan.purchase_order_id, DeliveryPlan.status)
        )
        return {
            order_id: self._dto(OrderDeliveryPlanSummary, status=status, delivery_count=count)
            for order_id, status, count in plans
        }

    def list_orders(
        self,
        *,
        page: int,
        page_size: int,
        search: str | None,
        sort_by: str | None = None,
        sort_direction: str = "asc",
        filters: POListFilters | None = None,
    ) -> OrderList:
        with self.factory() as session:
            conditions = self._list_conditions(PurchaseOrder, filters)
            if search:
                escaped = search.replace("\\", "\\\\").replace("%", r"\%").replace("_", r"\_")
                pattern = f"%{escaped}%"
                conditions.append(
                    or_(
                        PurchaseOrder.po_number.ilike(pattern, escape="\\"),
                        PurchaseOrder.buyer_name.ilike(pattern, escape="\\"),
                        PurchaseOrder.supplier_name.ilike(pattern, escape="\\"),
                    )
                )
            total = session.scalar(select(func.count()).select_from(PurchaseOrder).where(*conditions)) or 0
            item_count = (
                select(func.count(PurchaseOrderItem.id))
                .where(PurchaseOrderItem.purchase_order_id == PurchaseOrder.id)
                .correlate(PurchaseOrder)
                .scalar_subquery()
            )
            sort_columns = {
                "poNumber": PurchaseOrder.po_number,
                "buyerName": PurchaseOrder.buyer_name,
                "supplierName": PurchaseOrder.supplier_name,
                "poDate": PurchaseOrder.po_date,
                "createdAt": PurchaseOrder.created_at,
                "requestedDeliveryDate": PurchaseOrder.requested_delivery_date,
                "itemCount": item_count,
                "grandTotal": PurchaseOrder.grand_total,
            }
            column = sort_columns.get(sort_by)
            ordering = (
                [
                    column.is_(None).asc(),
                    column.desc() if sort_direction == "desc" else column.asc(),
                    PurchaseOrder.id.asc(),
                ]
                if column is not None
                else [PurchaseOrder.created_at.desc(), PurchaseOrder.id.desc()]
            )
            rows = session.execute(
                select(
                    PurchaseOrder,
                    item_count,
                )
                .where(*conditions)
                .order_by(*ordering)
                .offset((page - 1) * page_size)
                .limit(page_size)
            ).all()
            delivery_plans = self._delivery_plan_summaries(session, [order.id for order, _ in rows])
            summaries = [
                self._dto(
                    OrderSummary,
                    id=order.id,
                    source_request_id=order.source_request_id,
                    po_number=order.po_number,
                    po_date=order.po_date,
                    buyer_name=order.buyer_name,
                    supplier_name=order.supplier_name,
                    grand_total=order.grand_total,
                    currency=order.currency,
                    accepted_at=self._timestamp(order.accepted_at),
                    created_at=self._timestamp(order.created_at),
                    item_count=count,
                    requested_delivery_date=order.requested_delivery_date,
                    payment_terms=order.payment_terms,
                    ship_to_name=order.ship_to_name,
                    delivery_plan=delivery_plans.get(order.id),
                )
                for order, count in rows
            ]
        return self._dto(
            OrderList,
            items=summaries,
            page=page,
            page_size=page_size,
            total=total,
            total_pages=(total + page_size - 1) // page_size,
        )

    def iter_orders_for_export(self) -> Generator[OrderDetails]:
        """Use one read transaction and bounded batches, independent of list filters."""
        with self.factory() as session:
            order_count, newest_id = session.execute(
                select(func.count(PurchaseOrder.id), func.max(PurchaseOrder.id))
            ).one()
            item_count = session.scalar(select(func.count(PurchaseOrderItem.id))) or 0
            validate_export_size(order_count, item_count)
            if newest_id is None:
                return
            cursor: tuple[datetime, int] | None = None
            while True:
                conditions = [PurchaseOrder.id <= newest_id]
                if cursor is not None:
                    created_at, order_id = cursor
                    conditions.append(
                        or_(
                            PurchaseOrder.created_at < created_at,
                            and_(PurchaseOrder.created_at == created_at, PurchaseOrder.id < order_id),
                        )
                    )
                rows = session.execute(
                    select(PurchaseOrder, PORequest.reference)
                    .join(PORequest, PurchaseOrder.source_request_id == PORequest.id)
                    .where(*conditions)
                    .order_by(PurchaseOrder.created_at.desc(), PurchaseOrder.id.desc())
                    .limit(EXPORT_BATCH_SIZE)
                ).all()
                if not rows:
                    return
                grouped: dict[int, list[PurchaseOrderItem]] = defaultdict(list)
                for item in session.scalars(
                    select(PurchaseOrderItem)
                    .where(PurchaseOrderItem.purchase_order_id.in_([order.id for order, _reference in rows]))
                    .order_by(PurchaseOrderItem.purchase_order_id, PurchaseOrderItem.line_number)
                ):
                    grouped[item.purchase_order_id].append(item)
                for order, reference in rows:
                    yield self._dto(
                        OrderDetails,
                        id=order.id,
                        source_request_id=order.source_request_id,
                        source_request_reference=reference,
                        po=self._po_data(order, grouped[order.id]),
                        accepted_at=self._timestamp(order.accepted_at),
                        created_at=self._timestamp(order.created_at),
                        updated_at=self._timestamp(order.updated_at),
                    )
                last_order = rows[-1][0]
                cursor = (last_order.created_at, last_order.id)

    def get_order(self, order_id: int) -> OrderDetails:
        with self.factory() as session:
            order = session.get(PurchaseOrder, order_id)
            if order is None:
                raise self._not_found("Purchase Order")
            po = self._po_data(order, self._order_items(session, order_id))
            customer, ship_to_address = self._customer_links(session, order.customer_id, order.ship_to_address_id)
            return self._dto(
                OrderDetails,
                contact_submission=submission_details(session, order.source_request.source_document_id),
                id=order.id,
                source_request_id=order.source_request_id,
                source_request_reference=order.source_request.reference,
                po=po,
                product_images=self._order_images(session, order_id),
                resolutions=load_resolutions(session, order.source_request_id),
                customer=customer,
                ship_to_address=ship_to_address,
                delivery_plan=self._delivery_plan_summaries(session, [order_id]).get(order_id),
                accepted_at=self._timestamp(order.accepted_at),
                created_at=self._timestamp(order.created_at),
                updated_at=self._timestamp(order.updated_at),
            )

    def document_file(self, request_id: int | str) -> tuple[Path, str, str]:
        with self.factory() as session:
            request = self._request(session, request_id)
            document = session.get(SourceDocument, request.source_document_id)
            if document is None or document.storage_key is None:
                raise self._not_found("Document")
            key = document.storage_key
            filename = document.original_filename or f"document-{document.id}"
            mime_type = document.mime_type or "application/octet-stream"
        try:
            path = self.storage.path_for(key)
        except ValueError as exc:
            raise self._not_found("Document") from exc
        if not path.is_file():
            raise self._not_found("Document")
        return path, filename, mime_type
