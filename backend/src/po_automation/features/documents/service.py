"""Manual document ingestion and query of identification-stage progress."""

from collections.abc import Generator
from contextlib import contextmanager
from threading import Lock

from fastapi import UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from ...infra.database.models.documents import SourceDocument
from ...infra.database.models.orders import PORequest
from ...infra.database.models.processing import ProcessingJob
from ..processing.service import ProcessingService, utc_database_now
from .contracts import DocumentProcessingStatus, IngestedDocument
from .storage import LocalDocumentStorage


class DocumentIngestionService:
    """Persist one document and its IDENTIFY job atomically, with file rollback."""

    def __init__(
        self, factory: sessionmaker[Session], storage: LocalDocumentStorage, processing: ProcessingService
    ) -> None:
        self.session_factory = factory
        self.storage = storage
        self.processing = processing
        self._ingestion_lock = Lock()

    @contextmanager
    def idle_guard(self) -> Generator[bool]:
        """Prevent a demo reset from deleting a document during upload."""
        acquired = self._ingestion_lock.acquire(blocking=False)
        try:
            yield acquired
        finally:
            if acquired:
                self._ingestion_lock.release()

    def ingest(self, upload: UploadFile) -> IngestedDocument:
        with self._ingestion_lock:
            return self._ingest_locked(upload)

    @contextmanager
    def ingestion_guard(self) -> Generator[None]:
        """Coordinate another intake source with uploads and demo reset."""
        with self._ingestion_lock:
            yield

    def _ingest_locked(self, upload: UploadFile) -> IngestedDocument:
        saved = self.storage.save(upload)
        try:
            now = utc_database_now()
            with self.session_factory.begin() as session:
                document = SourceDocument(
                    source="UPLOAD",
                    original_filename=saved.original_filename,
                    mime_type=saved.mime_type,
                    file_size_bytes=saved.file_size_bytes,
                    storage_key=saved.storage_key,
                    file_sha256=saved.file_sha256,
                    classification=None,
                    received_at=now,
                )
                session.add(document)
                session.flush()
                job = self.processing.enqueue_in_session(session, "IDENTIFY", source_document_id=document.id)
                session.flush()
                result = IngestedDocument(
                    document_id=document.id,
                    identification_job_id=job.id,
                    job_status=job.status,
                    received_at=document.received_at,
                )
            return result
        except BaseException:
            # The file is outside MySQL's transaction, so explicitly compensate.
            self.storage.delete(saved.storage_key)
            raise

    def status(self, document_id: int) -> DocumentProcessingStatus | None:
        with self.session_factory() as session:
            document = session.get(SourceDocument, document_id)
            if document is None:
                return None
            job = session.scalar(
                select(ProcessingJob).where(
                    ProcessingJob.source_document_id == document_id,
                    ProcessingJob.stage == "IDENTIFY",
                )
            )
            request = session.scalar(select(PORequest).where(PORequest.source_document_id == document_id))
            extraction_job = session.scalar(
                select(ProcessingJob).where(
                    ProcessingJob.source_document_id == document_id,
                    ProcessingJob.stage == "EXTRACT",
                )
            )
            download_job = session.scalar(
                select(ProcessingJob).where(
                    ProcessingJob.source_document_id == document_id,
                    ProcessingJob.stage == "DOWNLOAD",
                )
            )
            current_job = (
                extraction_job
                if document.classification == "PO" and extraction_job is not None
                else (job or download_job)
            )
            return DocumentProcessingStatus(
                document_id=document.id,
                source=document.source,
                original_filename=document.original_filename,
                mime_type=document.mime_type,
                classification=document.classification,
                identification_job_id=job.id if job is not None else None,
                status=current_job.status if current_job is not None else "NOT_SCHEDULED",
                attempt_count=current_job.attempt_count if current_job is not None else 0,
                last_error_code=current_job.last_error_code if current_job is not None else None,
                last_error_message=current_job.last_error_message if current_job is not None else None,
                request_id=request.id if request is not None else None,
                request_reference=request.reference if request is not None else None,
                received_at=document.received_at,
                extraction_job_id=extraction_job.id if extraction_job is not None else None,
                extraction_status=extraction_job.status if extraction_job is not None else None,
                request_status=request.status if request is not None else None,
                download_job_id=download_job.id if download_job is not None else None,
                download_status=download_job.status if download_job is not None else None,
            )
