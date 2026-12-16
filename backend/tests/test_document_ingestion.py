"""Upload API, safe local storage, transaction rollback and queued jobs."""

import hashlib
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

import pytest
from document_fixtures import docx_bytes, pdf_bytes, xlsx_bytes
from fastapi.testclient import TestClient
from processing_fixtures import processing_test_database
from pydantic import SecretStr
from sqlalchemy import select

import po_automation.app as app_module
from po_automation.app import create_app
from po_automation.config import Settings
from po_automation.features.documents.contracts import DocumentReadFailure
from po_automation.features.documents.reader import read_document_text
from po_automation.features.documents.storage import LocalDocumentStorage
from po_automation.features.processing import ProcessingWorker, StageHandler, StageResult
from po_automation.infra.database.models.documents import SourceDocument
from po_automation.infra.database.models.processing import ProcessingJob


@pytest.fixture
def backend(monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
    engine, factory = processing_test_database(tmp_path / "uploads.sqlite")

    class FakeDatabase:
        def __init__(self, _url):
            self.session_factory = factory

        def dispose(self):
            engine.dispose()

    monkeypatch.setattr(app_module, "Database", FakeDatabase)
    root = tmp_path / "documents"
    app = create_app(
        Settings(
            database_url=SecretStr("mysql+pymysql://fake/po_automation"),
            processing_enabled=False,
            document_storage_dir=root,
            document_max_upload_bytes=1024 * 1024,
        )
    )
    with TestClient(app) as client:
        yield client, factory, root, app


def upload(client: TestClient, filename: str, data: bytes, mime_type: str = "application/octet-stream"):
    return client.post("/api/v1/requests/upload", files={"file": (filename, data, mime_type)})


@pytest.mark.parametrize(
    ("filename", "contents", "mime"),
    [
        ("po.PDF", pdf_bytes(), "application/pdf"),
        ("po.pdf", pdf_bytes(), "application/octet-stream"),
        ("po.docx", docx_bytes(), "application/octet-stream"),
        ("po.xlsx", xlsx_bytes(), "application/octet-stream"),
    ],
    ids=["pdf", "pdf-generic-mime", "docx", "xlsx"],
)
def test_upload_stores_source_and_queues_identification_atomically(
    backend,
    filename: str,
    contents: bytes,
    mime: str,
) -> None:
    client, factory, root, _app = backend
    response = upload(client, filename, contents, mime)
    assert response.status_code == 202, response.text
    body = response.json()
    assert body["status"] == "PENDING"  # No real IDENTIFY handler before Step 4.
    assert body["documentId"] > 0
    assert body["identificationJobId"] > 0
    assert body["receivedAt"].endswith("Z")
    assert "document_id" not in body

    with factory() as session:
        document = session.get(SourceDocument, body["documentId"])
        job = session.get(ProcessingJob, body["identificationJobId"])
        assert document.source == "UPLOAD"
        assert document.classification is None
        assert document.file_sha256 == hashlib.sha256(contents).hexdigest()
        assert document.original_filename == filename
        assert document.mime_type != "application/octet-stream"
        assert job.stage == "IDENTIFY"
        assert job.source_document_id == document.id
        assert job.status == "PENDING"
        assert job.attempt_count == 0
        path = root / document.storage_key
        assert path.read_bytes() == contents
        assert path.name != filename

    status = client.get(f"/api/v1/documents/{body['documentId']}/status")
    assert status.status_code == 200
    data = status.json()
    assert data["classification"] is None
    assert data["status"] == "PENDING"
    assert data["requestId"] is None
    assert data["identificationJobId"] == body["identificationJobId"]
    assert "storageKey" not in data


def test_same_manual_upload_twice_is_stored_as_two_independent_documents(backend) -> None:
    client, factory, _root, _ = backend
    first = upload(client, "p.pdf", pdf_bytes()).json()
    second = upload(client, "p.pdf", pdf_bytes()).json()
    assert first["documentId"] != second["documentId"]
    with factory() as session:
        assert len(session.scalars(select(SourceDocument)).all()) == 2
        assert len(session.scalars(select(ProcessingJob)).all()) == 2


@pytest.mark.parametrize(
    ("filename", "contents", "http_status", "error_code"),
    [
        ("unsupported.txt", b"not a PO", 415, "documents.unsupported_type"),
        ("fake.pdf", b"not actually a PDF", 422, "documents.invalid_file"),
        ("fake.docx", b"NOT A ZIP", 422, "documents.invalid_file"),
        ("mismatched.xlsx", docx_bytes(), 422, "documents.invalid_file"),
        ("mismatched.docx", xlsx_bytes(), 422, "documents.invalid_file"),
        ("empty.pdf", b"", 422, "documents.empty_file"),
        ("corrupt.pdf", b"%PDF-1.6\ngarbage", 422, "documents.invalid_file"),
    ],
    ids=[
        "unsupported",
        "fake-pdf",
        "invalid-docx",
        "docx-as-xlsx",
        "xlsx-as-docx",
        "empty-pdf",
        "corrupt-pdf",
    ],
)
def test_invalid_uploads_are_rejected_without_orphan_records(
    backend,
    filename: str,
    contents: bytes,
    http_status: int,
    error_code: str,
) -> None:
    client, factory, root, _ = backend
    response = upload(client, filename, contents)
    assert response.status_code == http_status, response.text
    assert response.json()["code"] == error_code
    with factory() as session:
        assert session.scalar(select(SourceDocument.id)) is None
        assert session.scalar(select(ProcessingJob.id)) is None
    assert not list(root.rglob("*.part"))
    assert not list(root.rglob("*.pdf"))
    assert not list(root.rglob("*.docx"))
    assert not list(root.rglob("*.xlsx"))


def test_size_limit_streaming_and_cleanup(backend) -> None:
    client, factory, root, app = backend
    app.state.document_ingestion_service.storage.max_upload_bytes = 300
    result = upload(client, "big.pdf", pdf_bytes())
    assert result.status_code == 413
    assert result.json()["code"] == "documents.too_large"
    with factory() as session:
        assert session.scalar(select(SourceDocument.id)) is None
    assert not list(root.rglob("*.part"))


def test_filename_sanitization_and_path_traversal_protection(backend) -> None:
    client, factory, root, app = backend
    response = upload(client, "C:\\temp\\personal\\po.pdf", pdf_bytes())
    assert response.status_code == 202
    with factory() as session:
        document = session.get(SourceDocument, response.json()["documentId"])
        assert document.original_filename == "po.pdf"
        assert document.storage_key.startswith("uploads/")
        assert "personal" not in document.storage_key
    storage = app.state.document_ingestion_service.storage
    for key in ("../../test.pdf", "/etc/passwd", "uploads/../../../test.pdf", "uploads\\unsafe.pdf", ""):
        with pytest.raises(ValueError):
            storage.path_for(key)


def test_database_failure_removes_file_and_rolls_back(backend, monkeypatch: pytest.MonkeyPatch) -> None:
    client, factory, root, app = backend

    def unavailable(*args, **kwargs):
        raise RuntimeError("example private customer information")

    monkeypatch.setattr(app.state.processing_service, "enqueue_in_session", unavailable)
    response = upload(client, "p.pdf", pdf_bytes())
    assert response.status_code == 500
    assert "private" not in response.text
    with factory() as session:
        assert session.scalar(select(SourceDocument.id)) is None
    assert not list(root.rglob("*.pdf"))


def test_status_not_found_and_without_database() -> None:
    app = create_app(Settings(database_url=None))
    with TestClient(app) as client:
        assert client.post("/api/v1/requests/upload", files={"file": ("p.pdf", pdf_bytes())}).status_code == 503
        assert client.get("/api/v1/documents/1/status").status_code == 503


def test_status_not_found(backend) -> None:
    client, *_ = backend
    response = client.get("/api/v1/documents/999/status")
    assert response.status_code == 404
    assert response.json()["code"] == "documents.not_found"


def test_docx_with_incorrect_inner_package_is_rejected(backend, tmp_path: Path) -> None:
    test_zip = tmp_path / "bad.docx"
    with ZipFile(test_zip, "w", ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", "whatever")
        archive.writestr("other.xml", "not a Word document")
    response = upload(backend[0], "bad.docx", test_zip.read_bytes())
    assert response.status_code == 422
    assert response.json()["code"] == "documents.invalid_file"


def test_reader_error_can_be_persisted_as_independent_identification_failure(backend) -> None:
    client, factory, root, app = backend
    uploaded = upload(client, "p.pdf", pdf_bytes()).json()
    with factory() as session:
        document = session.get(SourceDocument, uploaded["documentId"])
        path = root / document.storage_key
    path.write_bytes(b"corrupted local document contents")

    def execute(lease):
        read_document_text(path, "pdf")
        return StageResult()

    worker = ProcessingWorker(app.state.processing_service)
    worker.register("IDENTIFY", StageHandler(execute=execute))
    assert worker.run_once()
    status = client.get(f"/api/v1/documents/{uploaded['documentId']}/status").json()
    assert status["classification"] is None
    assert status["status"] == "FAILED"
    assert status["lastErrorCode"] == "document.read_failed"
    attempts = client.get(f"/api/v1/processing/jobs/{uploaded['identificationJobId']}").json()["attempts"]
    assert len(attempts) == 1
    assert attempts[0]["errorCode"] == "document.read_failed"
    assert attempts[0]["isRetryable"] is False
    assert "corrupted" not in str(attempts)


def test_reading_saved_pdf_for_later_identification(backend) -> None:
    client, factory, root, app = backend
    response = upload(client, "p.pdf", pdf_bytes())
    with factory() as session:
        document = session.get(SourceDocument, response.json()["documentId"])
        path = app.state.document_ingestion_service.storage.path_for(document.storage_key)
    assert "Purchase Order" in read_document_text(path, "pdf").text


def test_valid_scanned_pdf_is_stored_for_future_vision_fallback(backend) -> None:
    client, factory, root, app = backend
    result = upload(client, "scan.pdf", pdf_bytes(text=None))
    assert result.status_code == 202
    with factory() as session:
        document = session.get(SourceDocument, result.json()["documentId"])
        assert document.classification is None
        path = app.state.document_ingestion_service.storage.path_for(document.storage_key)
    with pytest.raises(DocumentReadFailure) as failure:
        read_document_text(path, "pdf")
    assert failure.value.code == "document.no_text"


def test_encrypted_pdf_is_rejected_before_database_insert(backend) -> None:
    from io import BytesIO

    from pypdf import PdfWriter

    writer = PdfWriter()
    writer.add_blank_page(width=300, height=400)
    writer.encrypt("password")
    output = BytesIO()
    writer.write(output)
    result = upload(backend[0], "protected.pdf", output.getvalue())
    assert result.status_code == 422
    assert result.json()["code"] == "documents.encrypted"


def test_storage_does_not_follow_symlinks_outside_its_root(tmp_path: Path) -> None:
    root = tmp_path / "source-files"
    root.mkdir()
    outside = tmp_path / "outside"
    outside.mkdir()
    try:
        (root / "uploads").symlink_to(outside, target_is_directory=True)
    except OSError, NotImplementedError:
        pytest.skip("Creating directory symlinks requires elevated privileges on some Windows machines.")
    storage = LocalDocumentStorage(root, max_upload_bytes=1024)
    with pytest.raises(ValueError):
        storage.path_for("uploads/escaped.pdf")
