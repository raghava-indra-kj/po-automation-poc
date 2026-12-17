"""Step 4/5 pipeline: binary identification, then fixed-schema PO extraction."""

import json
from dataclasses import dataclass
from typing import cast

from pydantic import ValidationError
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from ...core.request_references import generate_request_reference
from ...infra.ai.client import JsonAIClient
from ...infra.database.models.documents import SourceDocument
from ...infra.database.models.orders import PORequest, PORequestItem
from ...infra.database.models.processing import ProcessingJob
from ..customers.matching import link_request
from ..documents.contracts import MIME_TYPES, DocumentKind, DocumentReadFailure
from ..documents.reader import read_document_text
from ..documents.storage import LocalDocumentStorage
from ..emails.service import CustomerEmails
from ..line_checks.service import refresh_line_checks
from ..orders.amounts import recalculate_request
from ..processing.contracts import JobLease, ProcessingFailure, Stage, StageHandler, StageResult
from ..processing.service import ProcessingService, utc_database_now
from .contracts import PO_ITEM_COLUMNS, Classification, ExtractedPO, extraction_warnings, header_values
from .prompts import EXTRACTION_SYSTEM, IDENTIFICATION_SYSTEM, extraction_user_prompt, identification_user_prompt


@dataclass(frozen=True, slots=True)
class IdentificationOutput:
    classification: str


@dataclass(frozen=True, slots=True)
class ExtractionOutput:
    po: ExtractedPO


class PODocumentPipeline:
    """Stage handlers, with all model calls outside MySQL transactions."""

    def __init__(
        self,
        factory: sessionmaker[Session],
        storage: LocalDocumentStorage,
        processing: ProcessingService,
        client: JsonAIClient,
        *,
        identification_max_chars: int = 30_000,
        extraction_max_chars: int = 100_000,
        emails: CustomerEmails | None = None,
    ) -> None:
        self.factory = factory
        self.storage = storage
        self.processing = processing
        self.client = client
        self.emails = emails
        if identification_max_chars < 100 or extraction_max_chars < 100:
            raise ValueError("AI document text limits must be at least 100 characters.")
        self.identification_max_chars = identification_max_chars
        self.extraction_max_chars = extraction_max_chars

    def handlers(self) -> dict[Stage, StageHandler]:
        return {
            "IDENTIFY": StageHandler(
                execute=self.identify,
                commit_success=self.commit_identification,
                after_success=self.discard_non_po_content,
                on_failure=self.on_contact_identification_failure,
                on_retry=self.on_extraction_retry,
            ),
            "EXTRACT": StageHandler(
                execute=self.extract,
                commit_success=self.commit_extraction,
                on_failure=self.on_extraction_failure,
                on_retry=self.on_extraction_retry,
            ),
        }

    def _read(self, document_id: int) -> str:
        with self.factory() as session:
            document = session.get(SourceDocument, document_id)
            if document is None:
                raise ProcessingFailure("document.not_found", "Source document no longer exists.", retryable=False)
            key, mime = document.storage_key, document.mime_type
        if not key:
            raise ProcessingFailure("document.not_downloaded", "Source document is not stored yet.", retryable=True)
        kind = next((kind for kind, known in MIME_TYPES.items() if known == mime), None)
        if kind is None:
            raise ProcessingFailure("document.unsupported", "Document type is not supported.", retryable=False)
        try:
            path = self.storage.path_for(key)
            if not path.is_file():
                raise ProcessingFailure("document.missing_file", "Stored document is unavailable.", retryable=False)
            return read_document_text(path, cast(DocumentKind, kind)).text
        except ProcessingFailure:
            raise
        except OSError as exc:
            raise DocumentReadFailure(
                "document.read_failed", "Stored document could not be read.", retryable=True
            ) from exc
        except ValueError as exc:
            raise DocumentReadFailure("document.invalid_storage_key", "Invalid stored document reference.") from exc

    @staticmethod
    def _model_schema_error(response: object, error: ValidationError) -> ProcessingFailure:
        return ProcessingFailure(
            "ai.invalid_schema",
            "AI response did not match the required PO schema.",
            retryable=True,
            provider=getattr(response, "provider", None),
            model=getattr(response, "model", None),
            provider_request_id=getattr(response, "request_id", None),
            raw_ai_response=getattr(response, "raw_content", None),
            error_details={"validation_errors": json.loads(error.json(include_input=False, include_url=False))},
        )

    def identify(self, lease: JobLease) -> StageResult:
        if lease.source_document_id is None:
            raise ValueError("IDENTIFY requires a source document ID.")
        content = self._read(lease.source_document_id)
        # Never silently classify a truncated document as NOT_PO.
        if len(content) > self.identification_max_chars:
            raise ProcessingFailure(
                "ai.document_too_large",
                "The source document is too large for reliable identification.",
                retryable=False,
            )
        response = self.client.generate_json(IDENTIFICATION_SYSTEM, identification_user_prompt(content))
        try:
            result = Classification.model_validate(response.data)
        except ValidationError as exc:
            raise self._model_schema_error(response, exc) from exc
        if result.classification == "NOT_PO":
            with self.factory() as session:
                document = session.get(SourceDocument, lease.source_document_id)
                if document is not None and document.source == "CONTACT_FORM":
                    raise ProcessingFailure(
                        "contact.not_po", "The uploaded document is not a purchase order.", retryable=False
                    )
        return StageResult(
            payload=IdentificationOutput(result.classification),
            provider=response.provider,
            model=response.model,
            provider_request_id=response.request_id,
        )

    def commit_identification(self, session: Session, lease: JobLease, result: StageResult) -> None:
        if lease.source_document_id is None or not isinstance(result.payload, IdentificationOutput):
            raise ValueError("Unexpected identification output.")
        document = session.get(SourceDocument, lease.source_document_id)
        if document is None:
            raise RuntimeError("Source document disappeared before classification commit.")
        document.classification = result.payload.classification
        if result.payload.classification == "NOT_PO":
            document.sender_email = None
            document.email_subject = None
            document.original_filename = None
            document.file_sha256 = None
            document.file_size_bytes = None
            return
        request = session.scalar(select(PORequest).where(PORequest.source_document_id == document.id))
        if request is None:
            for attempt in range(10):
                request = PORequest(
                    reference=generate_request_reference(),
                    source_document_id=document.id,
                    status="PROCESSING",
                    sender_email=document.sender_email,
                    email_subject=document.email_subject,
                )
                try:
                    # A reference collision must not roll back the surrounding classification transaction.
                    with session.begin_nested():
                        session.add(request)
                        session.flush()
                    break
                except IntegrityError as error:
                    collision = "uq_pr_reference" in str(error.orig) or "po_requests.reference" in str(error.orig)
                    if not collision or attempt == 9:
                        raise
        if request.status != "PROCESSING":
            raise RuntimeError("Cannot reschedule extraction for a reviewed or accepted request.")
        self.processing.enqueue_in_session(session, "EXTRACT", source_document_id=document.id)
        if self.emails is not None:
            self.emails.queue_received(session, request)

    def discard_non_po_content(self, lease: JobLease, result: StageResult) -> None:
        """Remove ignored document content only AFTER classification commits successfully."""
        if lease.source_document_id is None or not isinstance(result.payload, IdentificationOutput):
            return
        if result.payload.classification != "NOT_PO":
            return
        with self.factory() as session:
            document = session.get(SourceDocument, lease.source_document_id)
            if document is None or document.classification != "NOT_PO" or not document.storage_key:
                return
            key = document.storage_key
        self.storage.delete(key)
        with self.factory.begin() as session:
            document = session.get(SourceDocument, lease.source_document_id)
            if document is not None and document.classification == "NOT_PO" and document.storage_key == key:
                document.storage_key = None

    def extract(self, lease: JobLease) -> StageResult:
        if lease.source_document_id is None:
            raise ValueError("EXTRACT requires a source document ID.")
        content = self._read(lease.source_document_id)
        if len(content) > self.extraction_max_chars:
            raise ProcessingFailure(
                "ai.document_too_large",
                "The source document is too large for reliable structured extraction.",
                retryable=False,
            )
        response = self.client.generate_json(EXTRACTION_SYSTEM, extraction_user_prompt(content))
        try:
            data = response.data
            if isinstance(data, dict) and isinstance(data.get("items"), list):
                if any(isinstance(item, dict) and "lineNumber" in item for item in data["items"]):
                    raise ProcessingFailure(
                        "ai.invalid_schema",
                        "AI response did not match the required PO schema.",
                        retryable=True,
                        provider=response.provider,
                        model=response.model,
                        provider_request_id=response.request_id,
                        raw_ai_response=response.raw_content,
                        error_details={"validation_errors": [{"loc": ["items", "lineNumber"], "msg": "Use sourceLineNumber as text."}]},
                    )
                data = {
                    **data,
                    "items": [
                        {**item, "lineNumber": index} if isinstance(item, dict) else item
                        for index, item in enumerate(data["items"], start=1)
                    ],
                }
            po = ExtractedPO.model_validate(data)
        except ValidationError as exc:
            raise self._model_schema_error(response, exc) from exc
        return StageResult(
            payload=ExtractionOutput(po),
            provider=response.provider,
            model=response.model,
            provider_request_id=response.request_id,
            raw_ai_response=response.raw_content,
        )

    def commit_extraction(self, session: Session, lease: JobLease, result: StageResult) -> None:
        if lease.source_document_id is None or not isinstance(result.payload, ExtractionOutput):
            raise ValueError("Unexpected extraction output.")
        request = session.scalar(
            select(PORequest).where(PORequest.source_document_id == lease.source_document_id).with_for_update()
        )
        if request is None or request.status not in ("PROCESSING", "FAILED"):
            raise RuntimeError("Extraction cannot update a missing, reviewed or accepted request.")
        po = result.payload.po
        for name, value in header_values(po).items():
            setattr(request, name, value)
        request.printed_grand_total = po.totals.grand_total
        link_request(session, request)
        session.execute(delete(PORequestItem).where(PORequestItem.request_id == request.id))
        session.flush()
        session.add_all(
            PORequestItem(
                request_id=request.id,
                printed_line_amount=item.line_amount,
                **{name: getattr(item, name) for name in PO_ITEM_COLUMNS},
            )
            for item in po.items
        )
        session.flush()
        recalculate_request(session, request)
        request.extraction_warnings = extraction_warnings(
            po, printed_grand_total=request.printed_grand_total, calculated_grand_total=request.grand_total
        )
        refresh_line_checks(session, request.id, now=utc_database_now())
        request.status = "PENDING_REVIEW"
        if self.emails is not None:
            self.emails.queue_discrepancy(session, request)

    @staticmethod
    def on_contact_identification_failure(session: Session, job: ProcessingJob) -> None:
        if job.source_document_id is None or job.status != "FAILED":
            return
        document = session.get(SourceDocument, job.source_document_id)
        if document is not None and document.source == "CONTACT_FORM":
            PODocumentPipeline.on_extraction_failure(session, job)

    @staticmethod
    def on_extraction_failure(session: Session, job: ProcessingJob) -> None:
        """Only terminal extraction failures appear as FAILED Requests; retries stay PROCESSING."""
        if job.source_document_id is None or job.status != "FAILED":
            return
        request = session.scalar(select(PORequest).where(PORequest.source_document_id == job.source_document_id))
        if request is not None and request.status == "PROCESSING":
            request.status = "FAILED"

    @staticmethod
    def on_extraction_retry(session: Session, job: ProcessingJob) -> None:
        if job.source_document_id is None:
            return
        request = session.scalar(select(PORequest).where(PORequest.source_document_id == job.source_document_id))
        if request is not None and request.status == "FAILED":
            request.status = "PROCESSING"
