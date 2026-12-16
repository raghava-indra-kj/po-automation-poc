"""Mailbox status and the explicit "Sync now" endpoint; the mailbox itself is set in .env."""

from dataclasses import asdict
from typing import Annotated

from fastapi import APIRouter, Depends, Request

from ...api.errors import ApiException
from ...api.schema import ApiSchema
from .client import MailGatewayError
from .sync import MailSyncService, SyncSummary

router = APIRouter(prefix="/mail", tags=["mail"])


class SyncRunSummary(ApiSchema):
    run_id: int
    status: str
    messages_discovered: int
    new_messages: int
    finished_at: str | None
    error_code: str | None
    error_message: str | None


class MailStatus(ApiSchema):
    configured: bool
    address: str | None
    folder: str
    # The APP_MAIL_* settings still missing from .env; empty once email is configured.
    missing_settings: list[str]
    last_sync: SyncRunSummary | None


def _summary(summary: SyncSummary | None) -> SyncRunSummary | None:
    return SyncRunSummary.model_validate(asdict(summary), by_name=True) if summary is not None else None


def sync_dependency(request: Request) -> MailSyncService:
    service: MailSyncService | None = getattr(request.app.state, "mail_sync_service", None)
    if service is None:
        raise ApiException(503, "Email not configured", "Set the APP_MAIL_* settings in .env.", "mail.not_configured")
    return service


@router.get("/status", response_model=MailStatus)
def get_status(request: Request) -> MailStatus:
    settings = request.app.state.settings
    service: MailSyncService | None = getattr(request.app.state, "mail_sync_service", None)
    return MailStatus.model_validate(
        {
            "configured": service is not None,
            "address": (settings.mail_address or "").strip() or None,
            "folder": settings.mail_folder,
            "missing_settings": settings.mail_missing_settings(),
            "last_sync": _summary(service.latest()) if service is not None else None,
        },
        by_name=True,
    )


@router.post("/sync", response_model=SyncRunSummary, status_code=202)
def synchronize(service: Annotated[MailSyncService, Depends(sync_dependency)]) -> SyncRunSummary:
    try:
        result = service.sync()
    except MailGatewayError as exc:
        raise ApiException(409, "Email sync already running", exc.message, exc.code) from exc
    if result.status == "FAILED":
        raise ApiException(
            502,
            "Email sync failed",
            result.error_message or "Email sync failed.",
            result.error_code or "mail.sync_failed",
        )
    return SyncRunSummary.model_validate(asdict(result), by_name=True)
