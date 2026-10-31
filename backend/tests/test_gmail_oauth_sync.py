"""Offline Gmail OAuth, discovery, downloading, identification and retry tests."""

import base64
from datetime import timedelta
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from cryptography.fernet import Fernet
from document_fixtures import pdf_bytes
from fastapi.testclient import TestClient
from processing_fixtures import processing_test_database
from pydantic import SecretStr
from sqlalchemy import func, select
from test_po_ai_pipeline import FakeAI, sample_po

import po_automation.app as app_module
from po_automation.config import Settings
from po_automation.features.documents.storage import LocalDocumentStorage
from po_automation.features.gmail.client import GMAIL_SCOPE, GMAIL_SEND_SCOPE, GoogleGateway
from po_automation.features.gmail.oauth import GmailOAuth
from po_automation.features.gmail.pipeline import GmailProcessingPipeline
from po_automation.features.gmail.sync import GmailSyncService
from po_automation.features.processing.service import ProcessingService, utc_database_now
from po_automation.features.processing.worker import ProcessingWorker
from po_automation.infra.database.models.documents import SourceDocument
from po_automation.infra.database.models.gmail import GmailConnection, GmailMessage, GmailSyncRun
from po_automation.infra.database.models.orders import PORequest
from po_automation.infra.database.models.processing import ProcessingAttempt, ProcessingJob

EMAIL_STAGES = {"EMAIL_RECEIVED", "EMAIL_DISCREPANCY", "EMAIL_DECISION"}


class MockGoogle:
    def __init__(self, *, page_limit: bool = False, error_download_once: bool = False) -> None:
        self.calls: list[str] = []
        self.page_limit = page_limit
        self.error_download_once = error_download_once
        self.pdf = base64.urlsafe_b64encode(pdf_bytes()).decode().rstrip("=")

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        self.calls.append(f"{request.method} {path}")
        if path == "/token":
            grant = request.content.decode()
            if "grant_type=refresh_token" in grant:
                return httpx.Response(200, json={"access_token": "access-refreshed", "expires_in": 3600})
            return httpx.Response(
                200,
                json={
                    "access_token": "access-first",
                    "refresh_token": "refresh-secret",
                    "expires_in": 3600,
                    "scope": f"openid email {GMAIL_SCOPE} {GMAIL_SEND_SCOPE}",
                },
            )
        if path == "/v1/userinfo":
            return httpx.Response(200, json={"sub": "account-123", "email": "user@example.com", "email_verified": True})
        if path == "/gmail/v1/users/me/messages":
            if self.page_limit and request.url.params.get("pageToken") != "next":
                return httpx.Response(200, json={"messages": [{"id": "msg1"}], "nextPageToken": "next"})
            if self.page_limit:
                return httpx.Response(200, json={"messages": [{"id": "msg2"}]})
            return httpx.Response(200, json={"messages": [{"id": "msg1"}, {"id": "msg2"}]})
        if path in ("/gmail/v1/users/me/messages/msg1", "/gmail/v1/users/me/messages/msg2"):
            name = path.rsplit("/", 1)[-1]
            return httpx.Response(
                200,
                json={
                    "id": name,
                    "threadId": "thread-" + name,
                    "internalDate": "1760000000000",
                    "payload": {
                        "headers": [
                            {"name": "From", "value": "Buyer <buyer@example.com>"},
                            {"name": "Subject", "value": "Order attachment"},
                        ],
                        "parts": [
                            {
                                "partId": "1",
                                "filename": "purchase-order.pdf",
                                "mimeType": "application/pdf",
                                "body": {"attachmentId": f"att-{name}", "size": len(pdf_bytes())},
                            }
                        ],
                    },
                },
            )
        if path.startswith("/gmail/v1/users/me/messages/") and "/attachments/" in path:
            if self.error_download_once:
                self.error_download_once = False
                return httpx.Response(503, json={"error": {"message": "sensitive provider error"}})
            return httpx.Response(200, json={"data": self.pdf, "size": len(pdf_bytes())})
        return httpx.Response(404, json={"error": "unknown mocked Google endpoint"})


def create_services(tmp_path: Path, google: MockGoogle, *, max_pages: int = 10):
    engine, factory = processing_test_database(tmp_path / "gmail.sqlite")
    gateway = GoogleGateway(httpx.Client(transport=httpx.MockTransport(google), timeout=2))
    oauth = GmailOAuth(
        factory,
        gateway,
        client_id="test-client",
        client_secret="test-secret",
        redirect_uri="http://127.0.0.1:8000/api/v1/gmail/callback",
        encryption_key=Fernet.generate_key().decode(),
    )
    processing = ProcessingService(factory)
    storage = LocalDocumentStorage(tmp_path / "documents", max_upload_bytes=20971520)
    sync_service = GmailSyncService(factory, oauth, processing, query="has:attachment", max_pages=max_pages)
    worker = ProcessingWorker(processing)
    for stage, handler in GmailProcessingPipeline(factory, oauth, storage, processing).handlers().items():
        worker.register(stage, handler)
    return engine, factory, gateway, oauth, sync_service, worker, storage


def authorize(oauth: GmailOAuth):
    state, nonce = oauth.new_state()
    assert oauth.verify_state(state, nonce)
    assert not oauth.verify_state(state, "wrong-cookie")
    return oauth.complete_authorization("mock-code")


def test_oauth_browser_state_encrypted_token_and_disconnect(tmp_path: Path) -> None:
    engine, factory, gateway, oauth, sync_service, _, _ = create_services(tmp_path, MockGoogle())
    try:
        state, nonce = oauth.new_state()
        assert oauth.verify_state(state, nonce)
        assert not oauth.verify_state(state[:-1] + "x", nonce)
        assert not oauth.verify_state(state, None)
        account = oauth.complete_authorization("test-code")
        assert account.email == "user@example.com"
        with factory() as session:
            stored = session.scalar(select(GmailConnection))
            assert stored is not None
            assert "access-first" not in stored.access_token_encrypted
            assert "refresh-secret" not in stored.refresh_token_encrypted
        assert oauth.current() is not None
        assert oauth.disconnect()
        assert oauth.current() is None
        with factory() as session:
            stored = session.scalar(select(GmailConnection))
            assert stored.status == "DISCONNECTED"
            assert stored.refresh_token_encrypted is None
    finally:
        gateway.close()
        engine.dispose()


def test_gmail_sync_full_processing_non_po_cleanup_and_dedup(tmp_path: Path) -> None:
    google = MockGoogle()
    engine, factory, gateway, oauth, sync_service, worker, storage = create_services(tmp_path, google)
    from po_automation.features.po_processing.service import PODocumentPipeline

    fake = FakeAI([{"classification": "PO"}, {"classification": "NOT_PO"}, sample_po()])
    for stage, handler in PODocumentPipeline(factory, storage, worker.service, fake).handlers().items():
        worker.register(stage, handler)
    try:
        authorize(oauth)
        result = sync_service.sync()
        assert result.status == "SUCCEEDED"
        assert result.new_messages == 2
        assert result.messages_discovered == 2
        for _ in range(20):
            if not worker.run_once():
                break
        with factory() as session:
            assert session.scalar(select(func.count()).select_from(GmailMessage)) == 2
            assert session.scalar(select(func.count()).select_from(SourceDocument)) == 2
            assert session.scalar(select(func.count()).select_from(PORequest)) == 1
            request = session.scalar(select(PORequest))
            assert request is not None
            assert request.status == "PENDING_REVIEW"
            assert request.sender_email == "buyer@example.com"
            assert request.email_subject == "Order attachment"
            assert request.po_number == "D-2026-110"
            ignored = session.scalar(select(SourceDocument).where(SourceDocument.classification == "NOT_PO"))
            assert ignored is not None and ignored.storage_key is None
            assert ignored.sender_email is None and ignored.email_subject is None
            assert ignored.original_filename is None and ignored.file_sha256 is None
            assert session.scalar(select(func.count()).select_from(ProcessingJob)) == 7
            assert session.scalar(select(func.count()).select_from(ProcessingAttempt)) == 7
        again = sync_service.sync()
        assert again.status == "SUCCEEDED" and again.new_messages == 0
        assert not worker.run_once()
        with factory() as session:
            assert session.scalar(select(func.count()).select_from(PORequest)) == 1
            assert session.scalar(select(func.count()).select_from(ProcessingJob)) == 7
    finally:
        gateway.close()
        engine.dispose()


def test_attachment_retry_does_not_redo_gmail_discovery_or_fetch(tmp_path: Path) -> None:
    google = MockGoogle(error_download_once=True)
    engine, factory, gateway, oauth, sync_service, worker, _ = create_services(tmp_path, google)
    try:
        authorize(oauth)
        assert sync_service.sync().status == "SUCCEEDED"
        assert worker.run_once()  # FETCH msg1
        assert worker.run_once()  # FETCH msg2
        assert worker.run_once()  # DOWNLOAD msg1 -> temporary HTTP 503
        with factory() as session:
            doc = session.scalar(
                select(SourceDocument).join(GmailMessage).where(GmailMessage.gmail_message_id == "msg1")
            )
            job = session.scalar(select(ProcessingJob).where(ProcessingJob.source_document_id == doc.id))
            assert job.status == "RETRY_WAIT"
            assert job.last_error_code == "gmail.provider_unavailable"
            assert job.attempt_count == 1
        with factory.begin() as session:
            job = session.get(ProcessingJob, job.id)
            job.next_attempt_at = utc_database_now() - timedelta(seconds=1)
        # The next due job may be another document. Drain ready jobs.
        for _ in range(10):
            if not worker.run_once():
                break
        with factory() as session:
            jobs = session.scalars(select(ProcessingJob)).all()
            retried = next(j for j in jobs if j.id == job.id)
            assert retried.status == "SUCCEEDED"
            assert retried.attempt_count == 2
            attempts = session.scalars(
                select(ProcessingAttempt)
                .where(ProcessingAttempt.job_id == job.id)
                .order_by(ProcessingAttempt.attempt_number)
            ).all()
            assert [a.status for a in attempts] == ["FAILED", "SUCCEEDED"]
            assert all(j.attempt_count == 1 for j in jobs if j.stage == "FETCH_MESSAGE")
    finally:
        gateway.close()
        engine.dispose()


def test_sync_page_limit_is_resumable(tmp_path: Path) -> None:
    google = MockGoogle(page_limit=True)
    engine, factory, gateway, oauth, sync_service, _, _ = create_services(tmp_path, google, max_pages=1)
    try:
        authorize(oauth)
        first = sync_service.sync()
        assert first.status == "PARTIAL" and first.new_messages == 1
        second = sync_service.sync()
        assert second.status == "SUCCEEDED" and second.new_messages == 1
        with factory() as session:
            assert session.scalar(select(func.count()).select_from(GmailMessage)) == 2
            runs = session.scalars(select(GmailSyncRun).order_by(GmailSyncRun.id)).all()
            assert runs[0].next_page_token == "next"
            assert runs[1].next_page_token is None
            assert session.scalar(select(GmailConnection)).last_synced_at is not None
        third = sync_service.sync()
        assert third.status == "PARTIAL" and third.new_messages == 0
        assert len([call for call in google.calls if call.endswith("/gmail/v1/users/me/messages")]) == 3
    finally:
        gateway.close()
        engine.dispose()


def test_token_refresh_and_authorization_failure(tmp_path: Path) -> None:
    google = MockGoogle()
    engine, factory, gateway, oauth, sync_service, _, _ = create_services(tmp_path, google)
    try:
        account = authorize(oauth)
        with factory.begin() as session:
            connection = session.get(GmailConnection, account.id)
            connection.token_expires_at = utc_database_now() - timedelta(seconds=1)
        assert sync_service.sync().status == "SUCCEEDED"
        assert "POST /token" in google.calls
        with factory() as session:
            connection = session.get(GmailConnection, account.id)
            assert oauth.fernet.decrypt(connection.access_token_encrypted.encode()).decode() == "access-refreshed"
    finally:
        gateway.close()
        engine.dispose()


def test_app_gmail_oauth_endpoints_register_and_validate_state(tmp_path: Path, monkeypatch) -> None:
    google = MockGoogle()
    engine, factory = processing_test_database(tmp_path / "app.sqlite")
    frontend = tmp_path / "frontend"
    frontend.mkdir()
    frontend.joinpath("index.html").write_text("<!doctype html><title>Requests</title>", encoding="utf-8")

    class FakeDatabase:
        def __init__(self, _url):
            self.session_factory = factory

        def dispose(self):
            engine.dispose()

    monkeypatch.setattr(app_module, "Database", FakeDatabase)
    gateway = GoogleGateway(httpx.Client(transport=httpx.MockTransport(google)))
    monkeypatch.setattr(app_module, "GoogleGateway", lambda: gateway)
    app = app_module.create_app(
        Settings(
            database_url=SecretStr("mysql+pymysql://mocked/db"),
            processing_enabled=False,
            document_storage_dir=tmp_path / "docs",
            frontend_dist=frontend,
            gmail_client_id="client-id",
            gmail_client_secret=SecretStr("client-secret"),
            gmail_token_encryption_key=SecretStr(Fernet.generate_key().decode()),
        )
    )
    # Customer emails are sent through the connected Gmail account, so they register with Gmail.
    assert set(app.state.processing_worker._handlers) == {"FETCH_MESSAGE", "DOWNLOAD", *EMAIL_STAGES}
    with TestClient(app) as client:
        assert client.get("/api/v1/gmail/status").json()["connected"] is False
        start = client.get("/api/v1/gmail/connect", follow_redirects=False)
        assert start.status_code == 302
        state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
        assert client.get("/api/v1/gmail/callback", params={"state": "invalid", "code": "hello"}).status_code == 400
        callback = client.get(
            "/api/v1/gmail/callback", params={"state": state, "code": "hello"}, follow_redirects=False
        )
        assert callback.status_code == 303, callback.text
        assert callback.headers["location"] == "/requests"
        assert callback.headers["cache-control"] == "no-store"
        assert 'po_gmail_oauth_state=""' in callback.headers["set-cookie"]
        page = client.get(callback.headers["location"], headers={"accept": "text/html"})
        assert page.status_code == 200
        assert page.headers["content-type"].startswith("text/html")
        assert "<title>Requests</title>" in page.text
        assert client.get("/api/v1/gmail/status").json()["connection"]["email"] == "user@example.com"
        assert client.get("/api/v1/gmail/status").json()["connected"] is True
        sync = client.post("/api/v1/gmail/sync")
        assert sync.status_code == 202 and sync.json()["newMessages"] == 2
        disconnected = client.delete("/api/v1/gmail/connection")
        assert disconnected.status_code == 200 and disconnected.json()["disconnected"] is True
        assert client.get("/api/v1/gmail/status").json()["connected"] is False
        assert client.post("/api/v1/gmail/sync").status_code == 409
    gateway.close()


def test_partial_gmail_settings_rejected() -> None:
    with pytest.raises(ValueError, match="Gmail integration needs"):
        Settings(gmail_client_id="client")


def test_oauth_callback_cookie_is_single_use(tmp_path: Path, monkeypatch) -> None:
    google = MockGoogle()
    engine, factory = processing_test_database(tmp_path / "cookie.sqlite")

    class FakeDatabase:
        def __init__(self, _url):
            self.session_factory = factory

        def dispose(self):
            engine.dispose()

    monkeypatch.setattr(app_module, "Database", FakeDatabase)
    gateway = GoogleGateway(httpx.Client(transport=httpx.MockTransport(google)))
    monkeypatch.setattr(app_module, "GoogleGateway", lambda: gateway)
    app = app_module.create_app(
        Settings(
            database_url=SecretStr("mysql+pymysql://mocked/db"),
            processing_enabled=False,
            document_storage_dir=tmp_path / "docs",
            gmail_client_id="id",
            gmail_client_secret=SecretStr("secret"),
            gmail_token_encryption_key=SecretStr(Fernet.generate_key().decode()),
        )
    )
    with TestClient(app) as client:
        start = client.get("/api/v1/gmail/connect", follow_redirects=False)
        query = parse_qs(urlsplit(start.headers["location"]).query)
        assert query["access_type"] == ["offline"]
        assert query["scope"] == [f"openid email {GMAIL_SCOPE} {GMAIL_SEND_SCOPE}"]
        state = query["state"][0]
        callback = client.get(
            "/api/v1/gmail/callback", params={"state": state, "code": "authorized"}, follow_redirects=False
        )
        assert callback.status_code == 303
        again = client.get("/api/v1/gmail/callback", params={"state": state, "code": "authorized"})
        assert again.status_code == 400
        assert again.json()["code"] == "gmail.invalid_oauth_state"
    gateway.close()


def test_gmail_sync_failure_is_recorded_and_visible(tmp_path: Path) -> None:
    class FailingGoogle(MockGoogle):
        def __call__(self, request):
            if request.url.path == "/gmail/v1/users/me/messages":
                return httpx.Response(503, json={"error": {"message": "sensitive-internal-trace"}})
            return super().__call__(request)

    google = FailingGoogle()
    engine, factory, gateway, oauth, sync_service, _, _ = create_services(tmp_path, google)
    try:
        authorize(oauth)
        result = sync_service.sync()
        assert result.status == "FAILED"
        assert result.error_code == "gmail.provider_unavailable"
        assert "sensitive" not in (result.error_message or "")
        assert sync_service.latest(oauth.current().id).status == "FAILED"
        with factory() as session:
            run = session.scalar(select(GmailSyncRun))
            assert run.finished_at is not None
            assert run.http_status == 503
            assert session.scalar(select(func.count()).select_from(GmailMessage)) == 0
    finally:
        gateway.close()
        engine.dispose()


def test_inline_gmail_part_downloads_without_attachment_id(tmp_path: Path) -> None:
    class InlineGoogle(MockGoogle):
        def __call__(self, request):
            if request.url.path == "/gmail/v1/users/me/messages":
                return httpx.Response(200, json={"messages": [{"id": "msg1"}]})
            if request.url.path == "/gmail/v1/users/me/messages/msg1":
                return httpx.Response(
                    200,
                    json={
                        "id": "msg1",
                        "internalDate": "1760000000000",
                        "payload": {
                            "parts": [
                                {
                                    "partId": "p0",
                                    "filename": "inline.pdf",
                                    "mimeType": "application/pdf",
                                    "body": {"data": self.pdf},
                                }
                            ]
                        },
                    },
                )
            return super().__call__(request)

    engine, factory, gateway, oauth, sync_service, worker, storage = create_services(tmp_path, InlineGoogle())
    try:
        authorize(oauth)
        assert sync_service.sync().status == "SUCCEEDED"
        assert worker.run_once()  # FETCH_MESSAGE
        assert worker.run_once()  # DOWNLOAD
        with factory() as session:
            doc = session.scalar(select(SourceDocument))
            assert doc is not None and doc.storage_key
            assert doc.gmail_attachment_id is None
            assert storage.path_for(doc.storage_key).exists()
            identify = session.scalar(select(ProcessingJob).where(ProcessingJob.stage == "IDENTIFY"))
            assert identify is not None and identify.status == "PENDING"
    finally:
        gateway.close()
        engine.dispose()


def test_malformed_attachment_data_fails_only_download(tmp_path: Path) -> None:
    class BrokenGoogle(MockGoogle):
        def __call__(self, request):
            if "/attachments/" in request.url.path:
                return httpx.Response(200, json={"data": "THIS IS NOT BASE64!!"})
            return super().__call__(request)

    engine, factory, gateway, oauth, sync_service, worker, _ = create_services(tmp_path, BrokenGoogle())
    try:
        authorize(oauth)
        assert sync_service.sync().status == "SUCCEEDED"
        assert worker.run_once() and worker.run_once()  # two FETCH jobs
        assert worker.run_once()  # DOWNLOAD, invalid base64
        with factory() as session:
            bad = session.scalar(
                select(ProcessingJob).where(ProcessingJob.stage == "DOWNLOAD").order_by(ProcessingJob.id)
            )
            assert bad.status == "FAILED"
            assert bad.last_error_code == "gmail.invalid_attachment_data"
            assert session.scalar(select(func.count()).select_from(PORequest)) == 0
            assert (
                session.scalar(
                    select(func.count())
                    .select_from(ProcessingJob)
                    .where(ProcessingJob.stage == "FETCH_MESSAGE", ProcessingJob.status == "SUCCEEDED")
                )
                == 2
            )
    finally:
        gateway.close()
        engine.dispose()


def test_interrupted_sync_resumes_last_persisted_cursor(tmp_path: Path) -> None:
    google = MockGoogle(page_limit=True)
    engine, factory, gateway, oauth, sync_service, _, _ = create_services(tmp_path, google, max_pages=1)
    try:
        account = authorize(oauth)
        first = sync_service.sync()
        assert first.status == "PARTIAL"
        with factory.begin() as session:
            run = GmailSyncRun(
                connection_id=account.id,
                gmail_query="has:attachment",
                status="RUNNING",
                next_page_token="next",
                pages_fetched=1,
            )
            session.add(run)
        second = sync_service.sync()
        assert second.status == "SUCCEEDED"
        with factory() as session:
            runs = session.scalars(select(GmailSyncRun).order_by(GmailSyncRun.id)).all()
            assert runs[-2].status == "PARTIAL" and runs[-2].error_code == "gmail.interrupted"
            assert session.scalar(select(func.count()).select_from(GmailMessage)) == 2
    finally:
        gateway.close()
        engine.dispose()


def test_missing_refresh_token_moves_connection_to_reauthorization(tmp_path: Path) -> None:
    google = MockGoogle()
    engine, factory, gateway, oauth, sync_service, _, _ = create_services(tmp_path, google)
    try:
        account = authorize(oauth)
        with factory.begin() as session:
            connected = session.get(GmailConnection, account.id)
            connected.refresh_token_encrypted = None
        result = sync_service.sync()
        assert result.status == "FAILED"
        assert result.error_code == "gmail.reauthorization_required"
        with factory() as session:
            assert session.get(GmailConnection, account.id).status == "REAUTH_REQUIRED"
    finally:
        gateway.close()
        engine.dispose()


def test_app_registers_all_four_stages_when_both_services_configured(tmp_path: Path, monkeypatch) -> None:
    engine, factory = processing_test_database(tmp_path / "full.sqlite")

    class FakeDatabase:
        def __init__(self, _url):
            self.session_factory = factory

        def dispose(self):
            engine.dispose()

    monkeypatch.setattr(app_module, "Database", FakeDatabase)
    monkeypatch.setattr(app_module, "OpenAICompatibleJsonClient", lambda **kwargs: FakeAI([]))
    google = MockGoogle()
    gateway = GoogleGateway(httpx.Client(transport=httpx.MockTransport(google)))
    monkeypatch.setattr(app_module, "GoogleGateway", lambda: gateway)
    app = app_module.create_app(
        Settings(
            database_url=SecretStr("mysql+pymysql://mocked/db"),
            processing_enabled=False,
            document_storage_dir=tmp_path / "docs",
            ai_api_key=SecretStr("fake"),
            ai_model="fake",
            gmail_client_id="test",
            gmail_client_secret=SecretStr("test"),
            gmail_token_encryption_key=SecretStr(Fernet.generate_key().decode()),
        )
    )
    assert set(app.state.processing_worker._handlers) == {
        "FETCH_MESSAGE",
        "DOWNLOAD",
        "IDENTIFY",
        "EXTRACT",
        *EMAIL_STAGES,
    }
    with TestClient(app) as client:
        assert "/api/v1/gmail/connect" in app.openapi()["paths"]
        assert client.get("/health").status_code == 200
    gateway.close()


def test_transient_discovery_error_retries_without_reimport(tmp_path: Path, monkeypatch) -> None:
    import po_automation.features.gmail.sync as sync_module

    monkeypatch.setattr(sync_module, "sleep", lambda _seconds: None)

    class FailOnceGoogle(MockGoogle):
        attempts = 0

        def __call__(self, request):
            if request.url.path == "/gmail/v1/users/me/messages":
                self.attempts += 1
                if self.attempts == 1:
                    return httpx.Response(503, json={"error": {"message": "temporary"}})
            return super().__call__(request)

    google = FailOnceGoogle()
    engine, factory, gateway, oauth, sync_service, _, _ = create_services(tmp_path, google)
    try:
        authorize(oauth)
        assert sync_service.sync().status == "SUCCEEDED"
        assert google.attempts == 2
        assert sync_service.sync().new_messages == 0
    finally:
        gateway.close()
        engine.dispose()


def test_gmail_403_quota_failure_is_retryable(tmp_path: Path) -> None:
    from po_automation.features.gmail.client import GoogleGatewayError

    def reply(_request):
        return httpx.Response(403, json={"error": {"errors": [{"reason": "userRateLimitExceeded"}]}})

    gateway = GoogleGateway(httpx.Client(transport=httpx.MockTransport(reply)))
    try:
        with pytest.raises(GoogleGatewayError) as error:
            gateway.request("GET", "https://gmail.googleapis.com/gmail/v1/users/me/messages", access_token="private")
        assert error.value.code == "gmail.rate_limited"
        assert error.value.retryable is True
    finally:
        gateway.close()


def test_status_api_reports_gmail_download_failure(tmp_path: Path, monkeypatch) -> None:
    class BrokenGoogle(MockGoogle):
        def __call__(self, request):
            if "/attachments/" in request.url.path:
                return httpx.Response(200, json={"data": "invalid*"})
            return super().__call__(request)

    google = BrokenGoogle()
    engine, factory = processing_test_database(tmp_path / "status.sqlite")

    class FakeDatabase:
        def __init__(self, _url):
            self.session_factory = factory

        def dispose(self):
            engine.dispose()

    monkeypatch.setattr(app_module, "Database", FakeDatabase)
    gateway = GoogleGateway(httpx.Client(transport=httpx.MockTransport(google)))
    monkeypatch.setattr(app_module, "GoogleGateway", lambda: gateway)
    app = app_module.create_app(
        Settings(
            database_url=SecretStr("mysql+pymysql://mocked/db"),
            processing_enabled=False,
            document_storage_dir=tmp_path / "docs",
            gmail_client_id="test",
            gmail_client_secret=SecretStr("test"),
            gmail_token_encryption_key=SecretStr(Fernet.generate_key().decode()),
        )
    )
    with TestClient(app) as client:
        start = client.get("/api/v1/gmail/connect", follow_redirects=False)
        state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
        assert (
            client.get(
                "/api/v1/gmail/callback", params={"state": state, "code": "ok"}, follow_redirects=False
            ).status_code
            == 303
        )
        assert client.post("/api/v1/gmail/sync").status_code == 202
        worker = app.state.processing_worker
        assert worker.run_once() and worker.run_once() and worker.run_once()
        with factory() as session:
            doc = session.scalar(select(SourceDocument).order_by(SourceDocument.id))
            assert doc is not None
            document_id = doc.id
        status = client.get(f"/api/v1/documents/{document_id}/status")
        assert status.status_code == 200
        assert status.json()["status"] == "FAILED"
        assert status.json()["downloadStatus"] == "FAILED"
        assert status.json()["downloadJobId"] > 0
        assert status.json()["identificationJobId"] is None
    gateway.close()
