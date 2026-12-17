"""Full identification -> extraction behavior against persistent ORM records.

All documents are synthetic; model output uses an in-memory fake, never a live AI provider.
"""

from datetime import datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
from document_fixtures import docx_bytes, pdf_bytes, xlsx_bytes
from fastapi import UploadFile
from processing_fixtures import processing_test_database
from pydantic import ValidationError
from sqlalchemy import func, select

from po_automation.features.documents.service import DocumentIngestionService
from po_automation.features.documents.storage import LocalDocumentStorage
from po_automation.features.po_processing.contracts import ExtractedPO, extraction_warnings
from po_automation.features.po_processing.prompts import EXTRACTION_EXAMPLE
from po_automation.features.po_processing.service import PODocumentPipeline
from po_automation.features.processing.contracts import ProcessingFailure
from po_automation.features.processing.service import ProcessingService
from po_automation.features.processing.worker import ProcessingWorker
from po_automation.infra.ai.client import AIJsonResponse
from po_automation.infra.database.models.documents import SourceDocument
from po_automation.infra.database.models.orders import PORequest, PORequestItem
from po_automation.infra.database.models.processing import ProcessingAttempt, ProcessingJob


def test_extraction_currency_is_fixed_even_when_omitted() -> None:
    data = sample_po()
    del data["currency"]
    po = ExtractedPO.model_validate(data)
    assert po.currency == "INR"
    assert po.totals.grand_total == Decimal("8997.50")


@pytest.mark.parametrize("currency", ["USD", "inr", None])
def test_extraction_contract_rejects_other_currencies(currency) -> None:
    with pytest.raises(ValidationError):
        ExtractedPO.model_validate({**sample_po(), "currency": currency})


class FakeAI:
    def __init__(self, responses: list[object]):
        self.responses = responses
        self.calls: list[tuple[str, str]] = []

    def generate_json(self, system: str, user: str) -> AIJsonResponse:
        self.calls.append((system, user))
        result = self.responses.pop(0)
        if isinstance(result, Exception):
            raise result
        if isinstance(result, AIJsonResponse):
            return result
        if isinstance(result, dict) and isinstance(result.get("items"), list):
            result = {
                **result,
                "items": [{key: value for key, value in item.items() if key != "lineNumber"} for item in result["items"]],
            }
        return AIJsonResponse(result, "fake-provider", "model-test", f"request-{len(self.calls)}")


class Clock:
    def __init__(self):
        self.now = datetime(2026, 10, 9, 11, 0, 0)

    def __call__(self):
        return self.now

    def advance(self, seconds: int) -> None:
        self.now += timedelta(seconds=seconds)


def sample_po() -> dict[str, Any]:
    import copy

    result: dict[str, Any] = copy.deepcopy(EXTRACTION_EXAMPLE)
    result.update({"poNumber": "D-2026-110", "poDate": "2026-10-09", "currency": "INR"})
    result["buyer"] = {"name": "Demo Salons", "address": "Warehouse 2", "gstin": None}
    result["supplier"] = {"name": "Color Labs", "address": None, "gstin": None}
    result["billTo"] = {"name": "Demo Salons", "address": "Bengaluru"}
    result["shipTo"] = {"name": "Warehouse", "address": "Peenya"}
    result["items"] = [
        {
            "lineNumber": 1,
            "productCode": "HC-1N",
            "description": "Hair Color 1N",
            "hsnCode": None,
            "quantity": "25.000",
            "uom": "pieces",
            "unitPrice": "245.0000",
            "taxRate": "18",
            "lineAmount": "6125.00",
        },
        {
            "lineNumber": 2,
            "productCode": "DEV-20",
            "description": "Developer",
            "hsnCode": None,
            "quantity": 5,
            "uom": "L",
            "unitPrice": "300.0000",
            "taxRate": "18",
            "lineAmount": "1500.00",
        },
    ]
    result["totals"] = {"subtotal": "7625.00", "taxAmount": "1372.50", "grandTotal": "8997.50"}
    result["paymentTerms"] = "Net 30 days"
    return result


@pytest.fixture
def pipeline(tmp_path: Path):
    engine, factory = processing_test_database(tmp_path / "pipeline.sqlite")
    clock = Clock()
    processing = ProcessingService(factory, clock=clock, lease_seconds=60)
    storage = LocalDocumentStorage(tmp_path / "storage", max_upload_bytes=5 * 1024 * 1024)
    ingest = DocumentIngestionService(factory, storage, processing)
    yield engine, factory, clock, processing, storage, ingest
    engine.dispose()


def ingest_file(ingestion: DocumentIngestionService, name="po.pdf", content=None) -> int:
    from io import BytesIO

    if content is None:
        content = pdf_bytes(text="Purchase Order No 123 Seller Buyer Items Qty 2")
    upload = UploadFile(file=BytesIO(content), filename=name)
    try:
        return ingestion.ingest(upload).document_id
    finally:
        upload.file.close()


def create_worker(factory, storage, processing, ai, **kwargs) -> ProcessingWorker:
    pipeline = PODocumentPipeline(factory, storage, processing, ai, **kwargs)
    worker = ProcessingWorker(processing)
    for stage, handler in pipeline.handlers().items():
        worker.register(stage, handler)
    return worker


def get_stage(factory, document_id: int, stage: str) -> ProcessingJob | None:
    with factory() as session:
        return session.scalar(
            select(ProcessingJob).where(
                ProcessingJob.source_document_id == document_id,
                ProcessingJob.stage == stage,
            )
        )


def required_stage(factory, document_id: int, stage: str) -> ProcessingJob:
    job = get_stage(factory, document_id, stage)
    assert job is not None
    return job


@pytest.mark.parametrize(
    "filename,contents",
    [
        pytest.param("po.pdf", pdf_bytes(), id="pdf"),
        pytest.param("po.docx", docx_bytes(), id="docx"),
        pytest.param("po.xlsx", xlsx_bytes(), id="xlsx"),
    ],
)
def test_positive_identification_extraction_and_warnings(pipeline, filename, contents) -> None:
    _engine, factory, _clock, processing, storage, ingestion = pipeline
    doc_id = ingest_file(ingestion, filename, contents)
    fake = FakeAI([{"classification": "PO"}, sample_po()])
    worker = create_worker(factory, storage, processing, fake)
    assert worker.run_once()
    with factory() as session:
        document = session.get(SourceDocument, doc_id)
        request = session.scalar(select(PORequest).where(PORequest.source_document_id == doc_id))
        assert document.classification == "PO"
        assert request is not None and request.status == "PROCESSING"
        extract_job = required_stage(factory, doc_id, "EXTRACT")
        assert extract_job is not None and extract_job.status == "PENDING"
    assert worker.run_once()
    assert not worker.run_once()
    with factory() as session:
        request = session.scalar(select(PORequest).where(PORequest.source_document_id == doc_id))
        assert request.status == "PENDING_REVIEW"
        assert request.po_number == "D-2026-110"
        assert request.po_date.isoformat() == "2026-10-09"
        assert request.currency == "INR"
        assert request.buyer_name == "Demo Salons"
        assert request.supplier_name == "Color Labs"
        assert request.bill_to_name == "Demo Salons"
        assert request.ship_to_address == "Peenya"
        # Totals are calculated from the lines; the printed total is kept to compare with.
        assert request.grand_total == Decimal("8997.50")
        assert request.printed_grand_total == Decimal("8997.50")
        assert request.payment_terms == "Net 30 days"
        assert request.extraction_warnings == []
        items = session.scalars(select(PORequestItem).order_by(PORequestItem.line_number)).all()
        assert len(items) == 2
        assert items[0].product_code == "HC-1N"
        assert items[0].quantity == Decimal("25.000")
        assert items[1].line_amount == Decimal("1500.00")
        jobs = session.scalars(select(ProcessingJob).order_by(ProcessingJob.id)).all()
        assert [(job.stage, job.status) for job in jobs] == [
            ("IDENTIFY", "SUCCEEDED"),
            ("EXTRACT", "SUCCEEDED"),
        ]
        attempts = session.scalars(select(ProcessingAttempt).order_by(ProcessingAttempt.id)).all()
        assert len(attempts) == 2
        assert all(a.status == "SUCCEEDED" for a in attempts)
        assert attempts[0].provider == "fake-provider"
        assert attempts[1].model == "model-test"
    assert len(fake.calls) == 2
    assert "Document text" in fake.calls[0][1]
    assert "Purchase Order" in fake.calls[0][1] or "PO Number" in fake.calls[0][1]
    assert "poNumber" in fake.calls[1][1]
    assert "APP_AI_API_KEY" not in fake.calls[0][1]


def test_negative_classification_creates_no_request(pipeline) -> None:
    _engine, factory, _clock, processing, storage, ingestion = pipeline
    doc_id = ingest_file(ingestion)
    worker = create_worker(factory, storage, processing, FakeAI([{"classification": "NOT_PO"}]))
    assert worker.run_once()
    assert not worker.run_once()
    with factory() as session:
        ignored = session.get(SourceDocument, doc_id)
        assert ignored.classification == "NOT_PO"
        assert ignored.storage_key is None  # Raw unrelated content is discarded.
        assert not list(storage.root.rglob("*.pdf"))
        assert session.scalar(select(PORequest.id)) is None
        assert get_stage(factory, doc_id, "EXTRACT") is None


@pytest.mark.parametrize(
    "unexpected",
    [
        {"classification": "UNCERTAIN"},
        {"classification": "MAYBE"},
        {"classification": "PO", "reason": "The email said so"},
        {},
    ],
)
def test_only_binary_identification_outcomes_are_accepted(pipeline, unexpected) -> None:
    _engine, factory, _clock, processing, storage, ingestion = pipeline
    doc_id = ingest_file(ingestion)
    worker = create_worker(factory, storage, processing, FakeAI([unexpected]))
    assert worker.run_once()
    with factory() as session:
        assert session.get(SourceDocument, doc_id).classification is None
        assert session.scalar(select(PORequest.id)) is None
        job = required_stage(factory, doc_id, "IDENTIFY")
        assert job.status == "RETRY_WAIT"
        assert job.last_error_code == "ai.invalid_schema"


def test_identification_timeout_retries_stage_without_classifying(pipeline) -> None:
    _engine, factory, clock, processing, storage, ingestion = pipeline
    doc_id = ingest_file(ingestion)
    fake = FakeAI(
        [
            ProcessingFailure("ai.timeout", "The AI provider timed out.", retryable=True, provider="fake"),
            {"classification": "PO"},
            sample_po(),
        ]
    )
    worker = create_worker(factory, storage, processing, fake)
    assert worker.run_once()
    assert required_stage(factory, doc_id, "IDENTIFY").status == "RETRY_WAIT"
    assert not worker.run_once()
    clock.advance(31)
    assert worker.run_once()
    assert required_stage(factory, doc_id, "IDENTIFY").attempt_count == 2
    assert worker.run_once()
    with factory() as session:
        assert session.get(SourceDocument, doc_id).classification == "PO"
        assert session.scalar(select(func.count()).select_from(PORequest)) == 1
        assert session.scalar(select(func.count()).select_from(PORequestItem)) == 2
        attempts = session.scalars(
            select(ProcessingAttempt)
            .where(
                ProcessingAttempt.job_id == required_stage(factory, doc_id, "IDENTIFY").id,
            )
            .order_by(ProcessingAttempt.attempt_number)
        ).all()
        assert [a.status for a in attempts] == ["FAILED", "SUCCEEDED"]
        assert attempts[0].error_code == "ai.timeout"
        assert attempts[0].is_retryable is True


def test_extraction_exhaustion_marks_request_failed_and_manual_retry_restores_it(pipeline) -> None:
    _engine, factory, clock, processing, storage, ingestion = pipeline
    doc_id = ingest_file(ingestion)
    fake = FakeAI([{"classification": "PO"}, {}, {}, {}, sample_po()])
    worker = create_worker(factory, storage, processing, fake)
    assert worker.run_once()
    for next_delay in (0, 31, 121):
        clock.advance(next_delay)
        assert worker.run_once()
    job = required_stage(factory, doc_id, "EXTRACT")
    assert job.status == "FAILED"
    assert job.attempt_count == 3
    assert job.last_error_code == "ai.invalid_schema"
    with factory() as session:
        request = session.scalar(select(PORequest).where(PORequest.source_document_id == doc_id))
        assert request.status == "FAILED"
        assert request.po_number is None
        assert session.scalar(select(func.count()).select_from(PORequestItem)) == 0
    processing.retry_failed(job.id)
    with factory() as session:
        request = session.scalar(select(PORequest).where(PORequest.source_document_id == doc_id))
        assert request.status == "PROCESSING"
    assert worker.run_once()
    with factory() as session:
        request = session.scalar(select(PORequest).where(PORequest.source_document_id == doc_id))
        assert request.status == "PENDING_REVIEW"
        assert session.scalar(select(func.count()).select_from(PORequestItem)) == 2
        attempts = session.scalars(select(ProcessingAttempt).where(ProcessingAttempt.job_id == job.id)).all()
        assert [a.status for a in attempts] == ["FAILED", "FAILED", "FAILED", "SUCCEEDED"]
        assert all(a.error_code == "ai.invalid_schema" for a in attempts[:3])


def test_extraction_attempts_store_unchanged_responses_and_validation_details(pipeline) -> None:
    _engine, factory, clock, processing, storage, ingestion = pipeline
    doc_id = ingest_file(ingestion)
    raw_invalid = '  {  "currency" : "USD" }\n'
    raw_malformed = '  { invalid JSON  '
    raw_success = '  { "valid" : "original formatting" }\n'
    valid_po = sample_po()
    for item in valid_po["items"]:
        del item["lineNumber"]
    fake = FakeAI(
        [
            {"classification": "PO"},
            AIJsonResponse({"currency": "USD"}, "fake", "test", raw_content=raw_invalid),
            ProcessingFailure("ai.invalid_json", "Invalid JSON.", retryable=True, raw_ai_response=raw_malformed),
            AIJsonResponse(valid_po, "fake", "test", raw_content=raw_success),
        ]
    )
    worker = create_worker(factory, storage, processing, fake)
    assert worker.run_once()
    assert worker.run_once()
    clock.advance(31)
    assert worker.run_once()
    clock.advance(121)
    assert worker.run_once()
    job = required_stage(factory, doc_id, "EXTRACT")
    with factory() as session:
        attempts = session.scalars(
            select(ProcessingAttempt)
            .where(ProcessingAttempt.job_id == job.id)
            .order_by(ProcessingAttempt.attempt_number)
        ).all()
        assert [attempt.raw_ai_response for attempt in attempts] == [raw_invalid, raw_malformed, raw_success]
        assert attempts[0].error_details["validation_errors"]
        assert any(error["loc"] == ["currency"] for error in attempts[0].error_details["validation_errors"])
        assert attempts[1].error_details is None
        assert attempts[2].status == "SUCCEEDED"


def test_missing_required_fields_are_null_with_review_warnings(pipeline) -> None:
    _engine, factory, _clock, processing, storage, ingestion = pipeline
    ingest_file(ingestion)
    po = sample_po()
    po["poNumber"] = None
    po["buyer"]["name"] = None
    po["items"][0]["quantity"] = None
    worker = create_worker(factory, storage, processing, FakeAI([{"classification": "PO"}, po]))
    assert worker.run_once() and worker.run_once()
    with factory() as session:
        request = session.scalar(select(PORequest))
        assert request.po_number is None
        assert request.buyer_name is None
        assert request.status == "PENDING_REVIEW"
        codes = {(w["code"], w["field"]) for w in request.extraction_warnings}
        assert ("missing_required", "poNumber") in codes
        assert ("missing_required", "buyer.name") in codes
        assert ("invalid_quantity", "items[0].quantity") in codes


def test_total_mismatch_is_review_warning_not_ai_retry() -> None:
    po = sample_po()
    warnings = extraction_warnings(
        ExtractedPO.model_validate(po), printed_grand_total=Decimal("99"), calculated_grand_total=Decimal("8997.50")
    )
    assert any(w["code"] == "total_mismatch" for w in warnings)
    matching = extraction_warnings(
        ExtractedPO.model_validate(po),
        printed_grand_total=Decimal("8997.50"),
        calculated_grand_total=Decimal("8997.50"),
    )
    assert not any(w["code"] == "total_mismatch" for w in matching)


def test_duplicate_model_line_numbers_are_reassigned_and_unexpected_fields_are_rejected(pipeline) -> None:
    _engine, factory, _clock, processing, storage, ingestion = pipeline
    doc_id = ingest_file(ingestion)
    po = sample_po()
    po["items"][1]["lineNumber"] = 1
    worker = create_worker(factory, storage, processing, FakeAI([{"classification": "PO"}, po]))
    assert worker.run_once() and worker.run_once()
    with factory() as session:
        assert session.scalar(select(func.count()).select_from(PORequestItem)) == 2
        assert required_stage(factory, doc_id, "EXTRACT").status == "SUCCEEDED"
    po = sample_po()
    po["buyer"]["injectedField"] = "yes"
    with pytest.raises(ValidationError):
        ExtractedPO.model_validate(po)


def test_printed_line_identifiers_are_preserved_and_internal_numbers_follow_document_order(pipeline) -> None:
    _engine, factory, _clock, processing, storage, ingestion = pipeline
    doc_id = ingest_file(ingestion)
    po = sample_po()
    first = po["items"][0]
    po["items"] = [
        {**first, "sourceLineNumber": source}
        for source in ("1.1", "1.10", "001", "A-03", None, "1.1")
    ]
    for item in po["items"]:
        del item["lineNumber"]
    worker = create_worker(factory, storage, processing, FakeAI([{"classification": "PO"}, po]))
    assert worker.run_once() and worker.run_once()
    with factory() as session:
        items = session.scalars(
            select(PORequestItem).where(PORequestItem.request_id == session.scalar(select(PORequest.id)))
            .order_by(PORequestItem.line_number)
        ).all()
        assert [item.line_number for item in items] == [1, 2, 3, 4, 5, 6]
        assert [item.source_line_number for item in items] == ["1.1", "1.10", "001", "A-03", None, "1.1"]
        assert required_stage(factory, doc_id, "EXTRACT").status == "SUCCEEDED"


def test_extraction_does_not_silently_truncate_large_document(pipeline) -> None:
    _engine, factory, _clock, processing, storage, ingestion = pipeline
    doc_id = ingest_file(ingestion, content=pdf_bytes(text="Long PO data " + "A" * 250))
    fake = FakeAI([{"classification": "PO"}])
    worker = create_worker(factory, storage, processing, fake, extraction_max_chars=120)
    assert worker.run_once() and worker.run_once()
    assert len(fake.calls) == 1  # EXTRACT was rejected before sending partial content.
    with factory() as session:
        assert required_stage(factory, doc_id, "EXTRACT").status == "FAILED"
        assert required_stage(factory, doc_id, "EXTRACT").last_error_code == "ai.document_too_large"
        assert session.scalar(select(PORequest.status)) == "FAILED"


def test_image_only_pdf_remains_unclassified_not_mislabelled(pipeline) -> None:
    _engine, factory, _clock, processing, storage, ingestion = pipeline
    doc_id = ingest_file(ingestion, content=pdf_bytes(text=None))
    fake = FakeAI([])
    worker = create_worker(factory, storage, processing, fake)
    assert worker.run_once()
    assert fake.calls == []
    with factory() as session:
        assert session.get(SourceDocument, doc_id).classification is None
        assert session.scalar(select(PORequest.id)) is None
        job = required_stage(factory, doc_id, "IDENTIFY")
        assert job.status == "FAILED"
        assert job.last_error_code == "document.no_text"


def test_identification_commit_failure_rolls_back_classification_and_request(pipeline) -> None:
    _engine, factory, _clock, processing, storage, ingestion = pipeline
    doc_id = ingest_file(ingestion)
    fake = FakeAI([{"classification": "PO"}])
    pipeline_service = PODocumentPipeline(factory, storage, processing, fake)
    original_enqueue = processing.enqueue_in_session

    def broken_enqueue(*args, **kwargs):
        raise RuntimeError("injected transaction failure with secret data")

    processing.enqueue_in_session = broken_enqueue
    worker = ProcessingWorker(processing)
    for stage, handler in pipeline_service.handlers().items():
        worker.register(stage, handler)
    assert worker.run_once()
    processing.enqueue_in_session = original_enqueue
    with factory() as session:
        assert session.get(SourceDocument, doc_id).classification is None
        assert session.scalar(select(PORequest.id)) is None
        assert session.scalar(select(func.count()).select_from(PORequestItem)) == 0
        job = required_stage(factory, doc_id, "IDENTIFY")
        assert job.status == "RETRY_WAIT"
        assert job.last_error_code == "processing.commit_failed"


def test_extraction_commit_failure_does_not_persist_partial_data(pipeline) -> None:
    _engine, factory, _clock, processing, storage, ingestion = pipeline
    doc_id = ingest_file(ingestion)
    fake = FakeAI([{"classification": "PO"}, sample_po()])
    pipeline_service = PODocumentPipeline(factory, storage, processing, fake)
    worker = ProcessingWorker(processing)
    handlers = pipeline_service.handlers()
    worker.register("IDENTIFY", handlers["IDENTIFY"])
    assert worker.run_once()

    def fail_after_writing(session, lease, result):
        pipeline_service.commit_extraction(session, lease, result)
        session.flush()
        raise RuntimeError("simulated storage outage - no partial PO")

    handler = handlers["EXTRACT"]
    from po_automation.features.processing.contracts import StageHandler

    worker.register(
        "EXTRACT",
        StageHandler(
            execute=handler.execute,
            commit_success=fail_after_writing,
            on_failure=handler.on_failure,
            on_retry=handler.on_retry,
        ),
    )
    assert worker.run_once()
    with factory() as session:
        request = session.scalar(select(PORequest))
        assert request.status == "PROCESSING"
        assert request.po_number is None
        assert session.scalar(select(func.count()).select_from(PORequestItem)) == 0
        assert required_stage(factory, doc_id, "EXTRACT").status == "RETRY_WAIT"


def test_classification_document_size_limit_never_creates_not_po(pipeline) -> None:
    _engine, factory, _clock, processing, storage, ingestion = pipeline
    doc_id = ingest_file(ingestion, content=pdf_bytes(text="Purchase Order " + "A" * 250))
    ai = FakeAI([])
    worker = create_worker(factory, storage, processing, ai, identification_max_chars=120)
    assert worker.run_once()
    assert ai.calls == []
    with factory() as session:
        assert session.get(SourceDocument, doc_id).classification is None
        assert session.scalar(select(PORequest.id)) is None
        assert required_stage(factory, doc_id, "IDENTIFY").last_error_code == "ai.document_too_large"


def test_po_header_and_item_contracts_match_database_columns() -> None:
    from po_automation.features.po_processing.contracts import PO_HEADER_COLUMNS, PO_ITEM_COLUMNS, header_values
    from po_automation.infra.database.models.orders import PORequest, PORequestItem

    assert len(PO_HEADER_COLUMNS) == 20
    assert len(PO_ITEM_COLUMNS) == 10
    assert set(header_values(ExtractedPO.model_validate(sample_po()))) == set(PO_HEADER_COLUMNS)
    assert all(name in PORequest.__table__.columns for name in PO_HEADER_COLUMNS)
    assert all(name in PORequestItem.__table__.columns for name in PO_ITEM_COLUMNS)
