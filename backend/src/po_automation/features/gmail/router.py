"""Gmail OAuth and explicit synchronization endpoints for a local single-user POC."""

from dataclasses import asdict
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import RedirectResponse

from ...api.errors import ApiException
from ...api.schema import ApiSchema
from .client import GoogleGatewayError
from .oauth import GmailOAuth
from .sync import GmailSyncService, SyncSummary

router = APIRouter(prefix="/gmail", tags=["gmail"])
STATE_COOKIE = "po_gmail_oauth_state"


class ConnectionSummary(ApiSchema):
    id: int
    email: str
    status: str


class SyncRunSummary(ApiSchema):
    run_id: int
    status: str
    pages_fetched: int
    messages_discovered: int
    new_messages: int
    error_code: str | None
    error_message: str | None


class GmailStatus(ApiSchema):
    connected: bool
    connection: ConnectionSummary | None
    last_sync: SyncRunSummary | None


class DisconnectResponse(ApiSchema):
    disconnected: bool


def oauth_dependency(request: Request) -> GmailOAuth:
    oauth: GmailOAuth | None = getattr(request.app.state, "gmail_oauth", None)
    if oauth is None:
        raise ApiException(503, "Unavailable", "Gmail OAuth is not configured.", "gmail.unavailable")
    return oauth


def sync_dependency(request: Request) -> GmailSyncService:
    service: GmailSyncService | None = getattr(request.app.state, "gmail_sync_service", None)
    if service is None:
        raise ApiException(503, "Unavailable", "Gmail sync is not configured.", "gmail.unavailable")
    return service


def _summary(summary: SyncSummary | None) -> SyncRunSummary | None:
    return SyncRunSummary.model_validate(asdict(summary), by_name=True) if summary is not None else None


def _google_api_error(error: GoogleGatewayError) -> ApiException:
    if error.code == "gmail.sync_in_progress":
        return ApiException(409, "Gmail sync already running", error.message, error.code)
    if error.code in ("gmail.disconnected", "gmail.reauthorization_required"):
        return ApiException(409, "Gmail authorization required", error.message, error.code)
    if error.code == "gmail.forbidden":
        return ApiException(403, "Gmail access denied", error.message, error.code)
    return ApiException(502, "Gmail integration failed", error.message, error.code)


@router.get("/status", response_model=GmailStatus)
def get_status(
    oauth: Annotated[GmailOAuth, Depends(oauth_dependency)],
    sync_service: Annotated[GmailSyncService, Depends(sync_dependency)],
) -> GmailStatus:
    account = oauth.current(connected_only=False)
    return GmailStatus.model_validate(
        {
            "connected": account is not None and account.status == "CONNECTED",
            "connection": asdict(account) if account is not None else None,
            "last_sync": _summary(sync_service.latest(account.id)) if account is not None else None,
        },
        by_name=True,
    )


@router.get("/connect")
def connect(oauth: Annotated[GmailOAuth, Depends(oauth_dependency)]) -> RedirectResponse:
    """Navigate the browser here, not fetch(); the state cookie binds the callback to this browser."""
    state, nonce = oauth.new_state()
    response = RedirectResponse(oauth.authorization_url(state), status_code=302)
    response.set_cookie(
        STATE_COOKIE,
        nonce,
        max_age=600,
        httponly=True,
        samesite="lax",
        secure=oauth.redirect_uri.lower().startswith("https://"),
        path="/api/v1/gmail",
    )
    response.headers["Cache-Control"] = "no-store"
    return response


@router.get("/callback", response_model=ConnectionSummary)
def callback(
    request: Request,
    response: Response,
    oauth: Annotated[GmailOAuth, Depends(oauth_dependency)],
    state: Annotated[str | None, Query(max_length=200)] = None,
    code: Annotated[str | None, Query(max_length=4096)] = None,
    error: Annotated[str | None, Query(max_length=100)] = None,
) -> ConnectionSummary:
    response.delete_cookie(STATE_COOKIE, path="/api/v1/gmail")
    if not state or not oauth.verify_state(state, request.cookies.get(STATE_COOKIE)):
        raise ApiException(
            400, "Invalid OAuth state", "Restart Gmail connection from this browser.", "gmail.invalid_oauth_state"
        )
    if error is not None:
        raise ApiException(
            400, "Gmail consent not completed", "Google authorization was not granted.", "gmail.oauth_denied"
        )
    if not code:
        raise ApiException(400, "Invalid OAuth callback", "Authorization code is missing.", "gmail.invalid_callback")
    try:
        account = oauth.complete_authorization(code)
    except GoogleGatewayError as exc:
        raise _google_api_error(exc) from exc
    response.headers["Cache-Control"] = "no-store"
    return ConnectionSummary.model_validate(asdict(account), by_name=True)


@router.delete("/connection", response_model=DisconnectResponse)
def disconnect(oauth: Annotated[GmailOAuth, Depends(oauth_dependency)]) -> DisconnectResponse:
    return DisconnectResponse(disconnected=oauth.disconnect())


@router.post("/sync", response_model=SyncRunSummary, status_code=202)
def synchronize(sync_service: Annotated[GmailSyncService, Depends(sync_dependency)]) -> SyncRunSummary:
    try:
        result = sync_service.sync()
    except GoogleGatewayError as exc:
        raise _google_api_error(exc) from exc
    if result.status == "FAILED":
        raise ApiException(
            502,
            "Gmail sync failed",
            result.error_message or "Gmail sync failed.",
            result.error_code or "gmail.sync_failed",
        )
    return SyncRunSummary.model_validate(asdict(result), by_name=True)
