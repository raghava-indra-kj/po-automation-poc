"""Request review, immutable Purchase Order and original-file HTTP APIs."""

from collections.abc import Iterator
from contextlib import closing
from datetime import UTC, datetime
from tempfile import SpooledTemporaryFile
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request
from fastapi import Path as APIPath
from fastapi.responses import FileResponse, Response, StreamingResponse
from starlette.background import BackgroundTask

from ...api.errors import ApiException
from ...core.request_references import REQUEST_REFERENCE_PATTERN
from .contracts import (
    AcceptedOrder,
    OrderDetails,
    OrderList,
    OrderSortColumn,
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
RequestIdentifier = Annotated[str, APIPath(pattern=rf"^(?:{REQUEST_REFERENCE_PATTERN}|[1-9][0-9]{{0,19}})$")]


def get_order_service(request: Request) -> PurchaseOrderService:
    service: PurchaseOrderService | None = getattr(request.app.state, "order_service", None)
    if service is None:
        raise ApiException(503, "Service unavailable", "MySQL PO storage is not configured.", "orders.unavailable")
    return service


@request_router.get("", response_model=RequestList)
def list_requests(
    service: Annotated[PurchaseOrderService, Depends(get_order_service)],
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100, alias="pageSize")] = 20,
    status: Literal["PROCESSING", "PENDING_REVIEW", "ACCEPTED", "REJECTED", "FAILED"] | None = None,
    source: Literal["GMAIL", "UPLOAD"] | None = None,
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
    )


@request_router.get("/{request_id}", response_model=RequestDetails)
def get_request(
    request_id: RequestIdentifier,
    service: Annotated[PurchaseOrderService, Depends(get_order_service)],
) -> RequestDetails:
    return service.get_request(request_id)


@request_router.patch("/{request_id}", response_model=RequestDetails)
def correct_request(
    request_id: RequestIdentifier,
    body: ReviewPatch,
    service: Annotated[PurchaseOrderService, Depends(get_order_service)],
) -> RequestDetails:
    return service.update_request(request_id, body)


@request_router.post("/{request_id}/accept", response_model=AcceptedOrder)
def accept_request(
    request_id: RequestIdentifier,
    service: Annotated[PurchaseOrderService, Depends(get_order_service)],
) -> AcceptedOrder:
    return service.accept_request(request_id)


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
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100, alias="pageSize")] = 20,
    search: Annotated[str | None, Query(max_length=200)] = None,
    sort_by: Annotated[OrderSortColumn | None, Query(alias="sortBy")] = None,
    sort_direction: Annotated[SortDirection, Query(alias="sortDirection")] = "asc",
) -> OrderList:
    return service.list_orders(
        page=page, page_size=page_size, search=search, sort_by=sort_by, sort_direction=sort_direction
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
    service: Annotated[PurchaseOrderService, Depends(get_order_service)],
) -> OrderDetails:
    return service.get_order(order_id)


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
