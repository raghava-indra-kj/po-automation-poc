"""Worker behavior, API contract, and application lifecycle checks."""

import time

import pytest
from fastapi.testclient import TestClient
from processing_fixtures import processing_test_database, seeded_document
from pydantic import SecretStr

import po_automation.app as app_module
from po_automation.app import create_app
from po_automation.config import Settings
from po_automation.features.processing import (
    ProcessingFailure,
    ProcessingService,
    ProcessingWorker,
    StageHandler,
    StageResult,
)


@pytest.fixture
def backend():
    engine, factory = processing_test_database()
    service = ProcessingService(factory, lease_seconds=60)
    yield service, factory
    engine.dispose()


def test_worker_runs_registered_handlers_only(backend) -> None:
    service, factory = backend
    with seeded_document(factory) as document_id:
        identify = service.enqueue("IDENTIFY", source_document_id=document_id)
        extract = service.enqueue("EXTRACT", source_document_id=document_id)
        worker = ProcessingWorker(service)
        assert not worker.run_once()
        worker.register("IDENTIFY", StageHandler(execute=lambda _: StageResult(provider="mock", model="classifier")))
        assert worker.run_once()
        assert not worker.run_once()
        assert service.get_job(identify.id)[0].status == "SUCCEEDED"
        assert service.get_job(extract.id)[0].status == "PENDING"
        with pytest.raises(ValueError, match="already has"):
            worker.register("IDENTIFY", StageHandler(execute=lambda _: StageResult()))


def test_worker_sanitizes_unknown_errors_and_does_not_retry(backend) -> None:
    service, factory = backend
    with seeded_document(factory) as document_id:
        job = service.enqueue("EXTRACT", source_document_id=document_id)

        def bad_handler(_: object) -> StageResult:
            raise RuntimeError("sensitive document contents")

        worker = ProcessingWorker(service)
        worker.register("EXTRACT", StageHandler(execute=bad_handler))
        assert worker.run_once()
        saved, attempts = service.get_job(job.id)
        assert saved.status == "FAILED"
        assert attempts[0].error_code == "processing.unexpected_error"
        assert "sensitive" not in str(attempts[0].error_message)
        assert not attempts[0].is_retryable


def test_worker_handles_commit_callback_failure_as_retryable(backend) -> None:
    service, factory = backend
    with seeded_document(factory) as document_id:
        job = service.enqueue("IDENTIFY", source_document_id=document_id)

        def error_commit(_session, _lease, _result):
            raise RuntimeError("cannot persist")

        worker = ProcessingWorker(service)
        worker.register("IDENTIFY", StageHandler(execute=lambda _: StageResult(), commit_success=error_commit))
        assert worker.run_once()
        saved, attempts = service.get_job(job.id)
        assert saved.status == "RETRY_WAIT"
        assert attempts[0].error_code == "processing.commit_failed"
        assert attempts[0].is_retryable


def test_without_mysql_api_returns_503_and_health_still_works() -> None:
    app = create_app(Settings(database_url=None))
    with TestClient(app) as client:
        assert client.get("/health").status_code == 200
        response = client.get("/api/v1/processing/issues")
        assert response.status_code == 503
        assert response.json()["code"] == "common.internal_error"  # Existing 5xx masking convention
        assert response.headers["content-type"].startswith("application/problem+json")


def test_processing_api_issue_detail_and_manual_retry(backend) -> None:
    service, factory = backend
    with seeded_document(factory) as document_id:
        job = service.enqueue("IDENTIFY", source_document_id=document_id)
        lease = service.claim_due(("IDENTIFY",))
        assert lease is not None
        service.complete_failure(
            lease, ProcessingFailure("document.bad_file", "Document cannot be read.", retryable=False)
        )

        app = create_app(Settings(database_url=None))
        app.state.processing_service = service
        with TestClient(app) as client:
            response = client.get("/api/v1/processing/issues?page=1&pageSize=20")
            assert response.status_code == 200
            body = response.json()
            assert body["total"] == 1
            assert body["items"][0]["jobId"] == job.id
            assert body["items"][0]["lastErrorCode"] == "document.bad_file"
            assert "attemptCount" in body["items"][0]
            assert "attempt_count" not in body["items"][0]

            detail = client.get(f"/api/v1/processing/jobs/{job.id}")
            assert detail.status_code == 200
            assert detail.json()["attempts"][0]["isRetryable"] is False
            assert detail.json()["attempts"][0]["errorCode"] == "document.bad_file"
            assert detail.json()["createdAt"].endswith("Z")

            retry = client.post(f"/api/v1/processing/jobs/{job.id}/retry")
            assert retry.status_code == 200
            assert retry.json()["status"] == "PENDING"
            conflict = client.post(f"/api/v1/processing/jobs/{job.id}/retry")
            assert conflict.status_code == 409
            assert conflict.json()["code"] == "processing.invalid_state"
            assert client.get("/api/v1/processing/jobs/999999").status_code == 404
            assert client.post("/api/v1/processing/jobs/999999/retry").status_code == 404
            bad_query = client.get("/api/v1/processing/issues?pageSize=500")
            assert bad_query.status_code == 422


def test_app_worker_starts_automatically_with_database(monkeypatch, tmp_path) -> None:
    engine, factory = processing_test_database(tmp_path / "worker.sqlite")

    class FakeDatabase:
        disposed = False

        def __init__(self, _url):
            self.session_factory = factory

        def dispose(self):
            self.disposed = True

    monkeypatch.setattr(app_module, "Database", FakeDatabase)
    app = create_app(
        Settings(
            database_url=SecretStr("mysql+pymysql://placeholder/po_automation"),
            processing_enabled=True,
            processing_poll_seconds=0.1,
        )
    )
    worker = app.state.processing_worker
    worker.register("IDENTIFY", StageHandler(execute=lambda _: StageResult()))

    with seeded_document(factory) as document_id:
        with TestClient(app):
            job = app.state.processing_service.enqueue("IDENTIFY", source_document_id=document_id)
            deadline = time.monotonic() + 4
            while time.monotonic() < deadline and app.state.processing_service.get_job(job.id)[0].status != "SUCCEEDED":
                time.sleep(0.025)
            assert app.state.processing_service.get_job(job.id)[0].status == "SUCCEEDED"
        assert app.state.database.disposed
        assert worker.stop()
    engine.dispose()
