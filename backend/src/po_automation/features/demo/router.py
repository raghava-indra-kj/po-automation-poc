"""Explicitly confirmed, loopback-only demo reset endpoint."""

from dataclasses import asdict
from ipaddress import ip_address
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request, Response

from ...api.errors import ApiException
from ...api.schema import ApiSchema
from .sample_pdfs import business_today, generate_archive
from .service import DemoResetService, ResetBusy

router = APIRouter(prefix="/demo", tags=["demo"])


class DemoResetCommand(ApiSchema):
    scope: Literal["email", "all"]
    confirmation: Literal["RESET"]


class DeletedRecordsView(ApiSchema):
    purchase_orders: int
    po_requests: int
    source_documents: int
    mail_messages: int
    mail_sync_runs: int
    processing_jobs: int
    processing_attempts: int


class DemoResetResponse(ApiSchema):
    scope: Literal["email", "all"]
    deleted: DeletedRecordsView
    files_deleted: int
    file_cleanup_failures: int


def get_demo_reset_service(request: Request) -> DemoResetService:
    # This application deliberately has no user authentication. Unless APP_DEMO_RESET_ALLOW_REMOTE is
    # turned off, any caller may reset the demo data, as on the hosted demo server.
    host = request.client.host if request.client is not None else ""
    try:
        local = ip_address(host).is_loopback
    except ValueError:
        local = False
    if not local and not request.app.state.settings.demo_reset_allow_remote:
        raise ApiException(403, "Local access required", "Demo reset requires a local connection.", "demo.local_only")
    service: DemoResetService | None = getattr(request.app.state, "demo_reset_service", None)
    if service is None:
        raise ApiException(503, "Unavailable", "MySQL is not configured.", "demo.unavailable")
    return service


@router.post("/reset", response_model=DemoResetResponse)
def reset_demo_data(
    command: DemoResetCommand,
    service: Annotated[DemoResetService, Depends(get_demo_reset_service)],
) -> DemoResetResponse:
    try:
        result = service.reset(command.scope)
    except ResetBusy as exc:
        raise ApiException(409, "Reset is busy", str(exc), "demo.busy") from exc
    return DemoResetResponse.model_validate(asdict(result), by_name=True)


@router.get("/purchase-orders.zip")
def download_sample_purchase_orders() -> Response:
    reference = business_today()
    return Response(
        generate_archive(reference),
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="purchase-orders-{reference.isoformat()}.zip"',
            "Cache-Control": "no-store",
        },
    )
