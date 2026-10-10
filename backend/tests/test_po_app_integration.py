"""Ensure the real FastAPI app wires configured AI stages automatically."""

from pathlib import Path

from document_fixtures import pdf_bytes
from fastapi.testclient import TestClient
from processing_fixtures import processing_test_database
from pydantic import SecretStr
from sqlalchemy import select
from test_po_ai_pipeline import FakeAI, sample_po

import po_automation.app as app_module
from po_automation.config import Settings
from po_automation.infra.database.models.orders import PORequest
from po_automation.infra.database.models.processing import ProcessingJob


def test_app_auto_registers_both_stages_and_status_tracks_extraction(tmp_path: Path, monkeypatch) -> None:
    engine, factory = processing_test_database(tmp_path / "app.sqlite")
    fake = FakeAI([{"classification": "PO"}, sample_po()])

    class FakeDatabase:
        def __init__(self, _url):
            self.session_factory = factory

        def dispose(self):
            engine.dispose()

    monkeypatch.setattr(app_module, "Database", FakeDatabase)
    monkeypatch.setattr(app_module, "OpenAICompatibleJsonClient", lambda **kwargs: fake)
    app = app_module.create_app(
        Settings(
            database_url=SecretStr("mysql+pymysql://fake/db"),
            processing_enabled=False,
            document_storage_dir=tmp_path / "documents",
            ai_api_key=SecretStr("private"),
            ai_model="mock-model",
        )
    )
    worker = app.state.processing_worker
    assert set(worker._handlers) == {"IDENTIFY", "EXTRACT"}
    assert app.state.po_pipeline is not None
    with TestClient(app) as client:
        uploaded = client.post("/api/v1/requests/upload", files={"file": ("p.pdf", pdf_bytes())})
        assert uploaded.status_code == 202
        document_id = uploaded.json()["documentId"]
        assert worker.run_once()  # IDENTIFY success
        intermediate = client.get(f"/api/v1/documents/{document_id}/status").json()
        assert intermediate["classification"] == "PO"
        assert intermediate["status"] == "PENDING"
        assert intermediate["extractionStatus"] == "PENDING"
        assert intermediate["requestStatus"] == "PROCESSING"
        assert intermediate["requestId"] is not None
        assert intermediate["identificationJobId"] == uploaded.json()["identificationJobId"]
        assert intermediate["extractionJobId"] > 0
        assert worker.run_once()  # EXTRACT success
        final = client.get(f"/api/v1/documents/{document_id}/status").json()
        assert final["status"] == "SUCCEEDED"
        assert final["requestStatus"] == "PENDING_REVIEW"
        assert final["classification"] == "PO"
        with factory() as session:
            request = session.scalar(select(PORequest))
            assert request is not None
            assert request.po_number == "D-2026-110"
            assert len(session.scalars(select(ProcessingJob)).all()) == 2


def test_missing_ai_credentials_leaves_identification_pending(tmp_path: Path, monkeypatch) -> None:
    engine, factory = processing_test_database(tmp_path / "no_ai.sqlite")

    class FakeDatabase:
        def __init__(self, _url):
            self.session_factory = factory

        def dispose(self):
            engine.dispose()

    monkeypatch.setattr(app_module, "Database", FakeDatabase)
    app = app_module.create_app(
        Settings(
            database_url=SecretStr("mysql+pymysql://fake/db"),
            document_storage_dir=tmp_path / "documents",
            processing_enabled=False,
        )
    )
    assert app.state.po_pipeline is None
    assert not app.state.processing_worker._handlers
    with TestClient(app) as client:
        uploaded = client.post("/api/v1/requests/upload", files={"file": ("p.pdf", pdf_bytes())})
        assert uploaded.status_code == 202
        assert not app.state.processing_worker.run_once()
        status = client.get(f"/api/v1/documents/{uploaded.json()['documentId']}/status").json()
        assert status["status"] == "PENDING"
        assert status["classification"] is None
        assert status["extractionJobId"] is None


def test_partial_ai_configuration_fails_fast_and_without_secrets() -> None:
    import pytest

    with pytest.raises(ValueError, match="APP_AI_API_KEY and APP_AI_MODEL"):
        Settings(ai_api_key=SecretStr("secret-only"))
    with pytest.raises(ValueError, match="APP_AI_API_KEY and APP_AI_MODEL"):
        Settings(ai_model="model-only")
    assert Settings(ai_enabled=False, ai_model="model-only").ai_enabled is False
