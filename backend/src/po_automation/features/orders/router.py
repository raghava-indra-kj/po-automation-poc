"""Request review, immutable Purchase Order and original-file HTTP APIs."""

from collections.abc import Iterator
from contextlib import closing
from datetime import UTC, date, datetime
from decimal import Decimal
from tempfile import SpooledTemporaryFile
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request
from fastapi import Path as APIPath
from fastapi.responses import FileResponse, Response, StreamingResponse
from starlette.background import BackgroundTask

from ...api.errors import ApiException, problem_response
from ...core.request_references import REQUEST_REFERENCE_PATTERN
from ...infra.logging import get_request_id
from ..resolutions.contracts import CustomerResolutionBody, ProductMatchApplyBody, ResolutionBody
from ..resolutions.product_suggestions import BatchProductSuggestions, ProductSuggestions, ProductSuggestionService
from .contracts import (
    AcceptBody,
    AcceptedOrder,
    CreateLineProduct,
    CustomerList,
    DuplicateCheckBody,
    DuplicateCheckResult,
    OrderDetails,
    OrderList,
    OrderSortColumn,
    POListFilters,
    RejectBody,
    RejectedRequest,
    RequestDetails,
    RequestList,
    RequestSortColumn,
    ReviewPatch,
    SortDirection,
)
from .excel_export import (
    XLSX_MEDIA_TYPE,
    ExcelExportTooLarge,
    build_order_excel,
    order_export_filename,
    write_orders_excel,
)
from .service import PurchaseOrderService

request_router = APIRouter(prefix="/requests", tags=["requests"])
order_router = APIRouter(prefix="/purchase-orders", tags=["purchase-orders"])
customer_router = APIRouter(prefix="/customers", tags=["customers"])
RequestIdentifier = Annotated[str, APIPath(pattern=rf"^(?:{REQUEST_REFERENCE_PATTERN}|[1-9][0-9]{{0,19}})$")]


def get_order_service(request: Request) -> PurchaseOrderService:
    service: PurchaseOrderService | None = getattr(request.app.state, "order_service", None)
    if service is None:
        raise ApiException(503, "Service unavailable", "MySQL PO storage is not configured.", "orders.unavailable")
    return service


def get_product_suggestion_service(request: Request) -> ProductSuggestionService:
    service = getattr(request.app.state, "product_suggestion_service", None)
    if service is None:
        raise ApiException(503, "Service unavailable", "Auto Detect is unavailable.", "product_suggestions.unavailable")
    return service


def get_list_filters(
    date_from: Annotated[date | None, Query(alias="dateFrom")] = None,
    date_to: Annotated[date | None, Query(alias="dateTo")] = None,
    customer: Annotated[str | None, Query(max_length=255)] = None,
    min_amount: Annotated[Decimal | None, Query(alias="minAmount", ge=0, max_digits=18, decimal_places=2)] = None,
    max_amount: Annotated[Decimal | None, Query(alias="maxAmount", ge=0, max_digits=18, decimal_places=2)] = None,
) -> POListFilters:
    if date_from is not None and date_to is not None and date_from > date_to:
        raise ApiException(
            422, "Invalid date range", "From Date must not be after To Date.", "orders.invalid_date_range"
        )
    if min_amount is not None and max_amount is not None and min_amount > max_amount:
        raise ApiException(
            422, "Invalid amount range", "Minimum must not exceed Maximum.", "orders.invalid_amount_range"
        )
    return POListFilters.model_validate(
        {
            "date_from": date_from,
            "date_to": date_to,
            "customer": customer.strip() or None if customer else None,
            "min_amount": min_amount,
            "max_amount": max_amount,
        },
        by_name=True,
    )


@customer_router.get("", response_model=CustomerList)
def lookup_customers(
    service: Annotated[PurchaseOrderService, Depends(get_order_service)],
    scope: Literal["purchase-orders", "requests"] = "purchase-orders",
    search: Annotated[str | None, Query(max_length=200)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100, alias="pageSize")] = 20,
) -> CustomerList:
    return service.lookup_customers(scope=scope, search=search, page=page, page_size=page_size)


@request_router.get("", response_model=RequestList)
def list_requests(
    service: Annotated[PurchaseOrderService, Depends(get_order_service)],
    filters: Annotated[POListFilters, Depends(get_list_filters)],
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100, alias="pageSize")] = 20,
    status: Literal["PROCESSING", "PENDING_REVIEW", "ACCEPTED", "REJECTED", "FAILED"] | None = None,
    source: Literal["EMAIL", "UPLOAD", "CONTACT_FORM"] | None = None,
    search: Annotated[str | None, Query(max_length=200)] = None,
    sort_by: Annotated[RequestSortColumn | None, Query(alias="sortBy")] = None,
    sort_direction: Annotated[SortDirection, Query(alias="sortDirection")] = "asc",
) -> RequestList:
    return service.list_requests(
        page=page,
        page_size=page_size,
        status=status,
        source=source,
        search=search,
        sort_by=sort_by,
        sort_direction=sort_direction,
        filters=filters,
    )


@request_router.get("/{request_id}", response_model=RequestDetails)
def get_request(
    request_id: RequestIdentifier,
    response: Response,
    service: Annotated[PurchaseOrderService, Depends(get_order_service)],
) -> RequestDetails:
    details = service.get_request(request_id)
    if details.contact_submission is not None:
        response.headers["Cache-Control"] = "no-store"
    return details


@request_router.patch("/{request_id}", response_model=RequestDetails)
def correct_request(
    request_id: RequestIdentifier,
    body: ReviewPatch,
    service: Annotated[PurchaseOrderService, Depends(get_order_service)],
) -> RequestDetails:
    return service.update_request(request_id, body)


@request_router.post("/{request_id}/duplicate-check", response_model=DuplicateCheckResult)
def check_request_duplicate(
    request_id: RequestIdentifier,
    body: DuplicateCheckBody,
    response: Response,
    service: Annotated[PurchaseOrderService, Depends(get_order_service)],
) -> DuplicateCheckResult:
    response.headers["Cache-Control"] = "no-store"
    return service.check_request_duplicate(request_id, customer_name=body.customer_name, po_number=body.po_number)


@request_router.post("/{request_id}/accept", response_model=AcceptedOrder)
def accept_request(
    request_id: RequestIdentifier,
    service: Annotated[PurchaseOrderService, Depends(get_order_service)],
    body: AcceptBody | None = None,
) -> AcceptedOrder:
    return service.accept_request(request_id, allow_duplicate=body.allow_duplicate if body else False)


@request_router.post("/{request_id}/lines/{line_number}/resolutions", response_model=RequestDetails)
def resolve_line(
    request_id: RequestIdentifier,
    line_number: Annotated[int, APIPath(ge=1, le=2_147_483_647)],
    body: ResolutionBody,
    service: Annotated[PurchaseOrderService, Depends(get_order_service)],
) -> RequestDetails:
    return service.resolve_line(request_id, line_number, body)


@request_router.post("/{request_id}/lines/{line_number}/product", response_model=RequestDetails)
def create_line_product(
    request_id: RequestIdentifier,
    line_number: Annotated[int, APIPath(ge=1, le=2_147_483_647)],
    body: CreateLineProduct,
    service: Annotated[PurchaseOrderService, Depends(get_order_service)],
) -> RequestDetails:
    return service.create_line_product(request_id, line_number, body)


@request_router.post("/{request_id}/product-suggestions", response_model=BatchProductSuggestions)
def suggest_request_products(
    request_id: RequestIdentifier,
    response: Response,
    service: Annotated[ProductSuggestionService, Depends(get_product_suggestion_service)],
) -> BatchProductSuggestions:
    response.headers["Cache-Control"] = "no-store"
    return service.suggest_batch(request_id)


@request_router.post("/{request_id}/product-matches", response_model=RequestDetails)
def apply_request_product_matches(
    request_id: RequestIdentifier,
    body: ProductMatchApplyBody,
    service: Annotated[PurchaseOrderService, Depends(get_order_service)],
) -> RequestDetails:
    return service.apply_product_matches(request_id, body)


@request_router.post("/{request_id}/lines/{line_number}/product-suggestions", response_model=ProductSuggestions)
def suggest_line_products(
    request_id: RequestIdentifier,
    line_number: Annotated[int, APIPath(ge=1, le=2_147_483_647)],
    response: Response,
    service: Annotated[ProductSuggestionService, Depends(get_product_suggestion_service)],
) -> ProductSuggestions | Response:
    response.headers["Cache-Control"] = "no-store"
    try:
        return service.suggest(request_id, line_number)
    except ApiException as exc:
        if exc.code not in {"product_suggestions.failed", "product_suggestions.unavailable"}:
            raise
        # These messages are fixed local microcopy, never provider errors or document content.
        return problem_response(
            exc.status_code,
            exc.title,
            exc.detail,
            code=exc.code,
            request_id=get_request_id(),
            headers={"Cache-Control": "no-store"},
        )


@request_router.post("/{request_id}/customer-resolutions", response_model=RequestDetails)
def resolve_customer(
    request_id: RequestIdentifier,
    body: CustomerResolutionBody,
    service: Annotated[PurchaseOrderService, Depends(get_order_service)],
) -> RequestDetails:
    return service.resolve_customer(request_id, body)


@request_router.post("/{request_id}/reject", response_model=RejectedRequest)
def reject_request(
    request_id: RequestIdentifier,
    body: RejectBody,
    service: Annotated[PurchaseOrderService, Depends(get_order_service)],
) -> RejectedRequest:
    return service.reject_request(request_id, body)


@request_router.get("/{request_id}/document", response_class=FileResponse)
def download_source_document(
    request_id: RequestIdentifier,
    service: Annotated[PurchaseOrderService, Depends(get_order_service)],
) -> FileResponse:
    """Only recognized PO Requests expose their source document; never expose storage keys."""
    path, name, mime = service.document_file(request_id)
    return FileResponse(
        path,
        media_type=mime,
        filename=name,
        content_disposition_type="inline" if mime == "application/pdf" else "attachment",
        headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"},
    )


@order_router.get("", response_model=OrderList)
def list_orders(
    service: Annotated[PurchaseOrderService, Depends(get_order_service)],
    filters: Annotated[POListFilters, Depends(get_list_filters)],
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100, alias="pageSize")] = 20,
    search: Annotated[str | None, Query(max_length=200)] = None,
    sort_by: Annotated[OrderSortColumn | None, Query(alias="sortBy")] = None,
    sort_direction: Annotated[SortDirection, Query(alias="sortDirection")] = "asc",
) -> OrderList:
    return service.list_orders(
        page=page, page_size=page_size, search=search, sort_by=sort_by, sort_direction=sort_direction, filters=filters
    )


@order_router.get("/export/excel", response_class=StreamingResponse)
def export_all_orders_excel(
    service: Annotated[PurchaseOrderService, Depends(get_order_service)],
) -> StreamingResponse:
    output = SpooledTemporaryFile(max_size=8 * 1024 * 1024, mode="w+b")
    try:
        with closing(service.iter_orders_for_export()) as orders:
            write_orders_excel(orders, output)
        size = output.tell()
        output.seek(0)
    except ExcelExportTooLarge as exc:
        output.close()
        raise ApiException(
            413, "Export too large", "The export exceeds Excel's worksheet row limit.", "orders.export_too_large"
        ) from exc
    except BaseException:
        output.close()
        raise

    def chunks() -> Iterator[bytes]:
        try:
            while chunk := output.read(64 * 1024):
                yield chunk
        finally:
            output.close()

    filename = f"Purchase-Orders-{datetime.now(UTC):%Y-%m-%d}.xlsx"
    return StreamingResponse(
        chunks(),
        media_type=XLSX_MEDIA_TYPE,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Content-Length": str(size),
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
        },
        background=BackgroundTask(output.close),
    )


@order_router.get("/{order_id}", response_model=OrderDetails)
def get_order(
    order_id: Annotated[int, APIPath(ge=1)],
    response: Response,
    service: Annotated[PurchaseOrderService, Depends(get_order_service)],
) -> OrderDetails:
    details = service.get_order(order_id)
    if details.contact_submission is not None:
        response.headers["Cache-Control"] = "no-store"
    return details


@order_router.get("/{order_id}/export/excel", response_class=Response)
def export_order_excel(
    order_id: Annotated[int, APIPath(ge=1)],
    service: Annotated[PurchaseOrderService, Depends(get_order_service)],
) -> Response:
    order = service.get_order(order_id)
    return Response(
        content=build_order_excel(order),
        media_type=XLSX_MEDIA_TYPE,
        headers={
            "Content-Disposition": f'attachment; filename="{order_export_filename(order)}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
        },
    )
