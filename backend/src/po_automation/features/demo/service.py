"""Foreign-key-safe local demo reset, with post-commit document cleanup."""

import logging
import re
from contextlib import ExitStack
from dataclasses import dataclass
from threading import Lock
from typing import Literal

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.sql.elements import ColumnElement

from ...infra.database.base import Base
from ...infra.database.models.contact import ContactSubmissionLimit
from ...infra.database.models.customers import Customer
from ...infra.database.models.delivery_plans import DeliveryPlan, PlannedDelivery, PlannedDeliveryItem
from ...infra.database.models.documents import SourceDocument
from ...infra.database.models.gmail import GmailConnection, GmailMessage, GmailSyncRun
from ...infra.database.models.orders import PORequest, PurchaseOrder
from ...infra.database.models.processing import ProcessingAttempt, ProcessingJob
from ..documents.service import DocumentIngestionService
from ..documents.storage import LocalDocumentStorage
from ..gmail.sync import GmailSyncService
from ..processing.worker import ProcessingWorker
from ..products.service import ProductService
from .catalog import restore_demo_catalog

logger = logging.getLogger("po_automation.demo.reset")
type ResetScope = Literal["gmail", "all"]
_STORAGE_NAME = re.compile(r"[0-9a-f]{32}\.(?:pdf|docx|xlsx)\Z")


class ResetBusy(Exception):
    """A reset or processing operation is currently active."""


@dataclass(frozen=True)
class DeletedRecords:
    purchase_orders: int
    po_requests: int
    source_documents: int
    gmail_messages: int
    gmail_sync_runs: int
    processing_jobs: int
    processing_attempts: int


@dataclass(frozen=True)
class DemoResetResult:
    scope: ResetScope
    deleted: DeletedRecords
    files_deleted: int
    file_cleanup_failures: int


class DemoResetService:
    """Clear selected business and sync records, never Gmail credentials or mailboxes.

    This local POC runs one worker process. Idle guards prevent its worker,
    in-flight uploads and Gmail discovery from creating records or files during
    a reset. The database transaction commits before file deletion begins.
    """

    def __init__(
        self,
        factory: sessionmaker[Session],
        storage: LocalDocumentStorage,
        *,
        worker: ProcessingWorker | None = None,
        ingestion: DocumentIngestionService | None = None,
        gmail_sync: GmailSyncService | None = None,
        products: ProductService | None = None,
    ) -> None:
        self.products = products
        self.factory = factory
        self.storage = storage
        self.worker = worker
        self.ingestion = ingestion
        self.gmail_sync = gmail_sync
        self._reset_lock = Lock()

    @staticmethod
    def _count(session: Session, model: type[Base], *conditions: ColumnElement[bool]) -> int:
        return int(session.scalar(select(func.count()).select_from(model).where(*conditions)) or 0)

    @staticmethod
    def _scope_condition(scope: ResetScope) -> ColumnElement[bool] | None:
        if scope == "gmail":
            return SourceDocument.source == "GMAIL"
        return None

    def _delete_records(
        self, scope: ResetScope, images: dict[str, str | None] | None = None
    ) -> tuple[DeletedRecords, set[str]]:
        with self.factory.begin() as session:
            source_filter = self._scope_condition(scope)
            document_ids = select(SourceDocument.id)
            if source_filter is not None:
                document_ids = document_ids.where(source_filter)

            request_ids = select(PORequest.id).where(PORequest.source_document_id.in_(document_ids))
            order_ids = select(PurchaseOrder.id).where(PurchaseOrder.source_request_id.in_(request_ids))
            # Serialize with plan writers before removing any dependent rows.
            session.scalars(order_ids.order_by(PurchaseOrder.id).with_for_update()).all()
            job_ids = select(ProcessingJob.id)
            if scope == "gmail":
                job_ids = job_ids.where(
                    (ProcessingJob.source_document_id.in_(document_ids))
                    | (ProcessingJob.gmail_message_record_id.is_not(None))
                )

            key_query = select(SourceDocument.storage_key).where(SourceDocument.storage_key.is_not(None))
            if source_filter is not None:
                key_query = key_query.where(source_filter)
            keys = {key for key in session.scalars(key_query) if key is not None}
            deleted = DeletedRecords(
                purchase_orders=self._count(session, PurchaseOrder, PurchaseOrder.source_request_id.in_(request_ids))
                if scope == "gmail"
                else self._count(session, PurchaseOrder),
                po_requests=self._count(session, PORequest, PORequest.id.in_(request_ids))
                if scope == "gmail"
                else self._count(session, PORequest),
                source_documents=self._count(session, SourceDocument, source_filter)
                if source_filter is not None
                else self._count(session, SourceDocument),
                gmail_messages=self._count(session, GmailMessage),
                gmail_sync_runs=self._count(session, GmailSyncRun),
                processing_jobs=self._count(session, ProcessingJob, ProcessingJob.id.in_(job_ids))
                if scope == "gmail"
                else self._count(session, ProcessingJob),
                processing_attempts=self._count(session, ProcessingAttempt, ProcessingAttempt.job_id.in_(job_ids))
                if scope == "gmail"
                else self._count(session, ProcessingAttempt),
            )

            for model in (PlannedDeliveryItem, PlannedDelivery, DeliveryPlan):
                session.execute(delete(model).where(model.purchase_order_id.in_(order_ids)))
            # RESTRICT: purchase_orders -> po_requests -> source_documents.
            session.execute(delete(PurchaseOrder).where(PurchaseOrder.source_request_id.in_(request_ids)))
            # Avoid MySQL's target-table-in-subquery restriction when deleting Requests.
            session.execute(delete(PORequest).where(PORequest.source_document_id.in_(document_ids)))
            if scope == "all":
                session.execute(delete(SourceDocument))
            # Gmail messages cascade to Gmail documents, message/document jobs and attempts.
            session.execute(delete(GmailMessage))
            # Gmail messages reference their first sync run with ON DELETE RESTRICT.
            session.execute(delete(GmailSyncRun))
            session.execute(update(GmailConnection).values(last_synced_at=None))

            if scope == "all":
                # Orders and requests reference the customer, address, and product masters.
                session.execute(delete(Customer))
                session.execute(delete(ContactSubmissionLimit))
                restore_demo_catalog(session, images)

            return deleted, keys

    def _cleanup_files(self, keys: set[str], *, sweep_orphans: bool) -> tuple[int, int]:
        removed = 0
        failed = 0
        if sweep_orphans:
            # The dedicated storage root is protected by the idle guards. Sweep
            # only files with the application's UUID-based upload filenames.
            try:
                directory = self.storage.root / "uploads"
                if directory.is_dir() and not directory.is_symlink():
                    for candidate in directory.iterdir():
                        if _STORAGE_NAME.fullmatch(candidate.name):
                            keys.add(f"uploads/{candidate.name}")
            except OSError as exc:
                failed += 1
                logger.warning("Demo document scan failed.", extra={"error_type": type(exc).__name__})
        for key in keys:
            try:
                path = self.storage.path_for(key)
                existed = path.is_file()
                self.storage.delete(key)
                if existed:
                    removed += 1
            except (OSError, ValueError) as exc:
                failed += 1
                logger.warning("Demo document cleanup failed.", extra={"error_type": type(exc).__name__})
        return removed, failed

    def reset(self, scope: ResetScope) -> DemoResetResult:
        if scope not in ("gmail", "all"):
            raise ValueError("Unsupported reset scope")
        if not self._reset_lock.acquire(blocking=False):
            raise ResetBusy("Another demo reset is already in progress.")
        try:
            with ExitStack() as stack:
                if self.gmail_sync is not None and not stack.enter_context(self.gmail_sync.idle_guard()):
                    raise ResetBusy("Gmail synchronization is active. Try again after it completes.")
                if self.worker is not None and not stack.enter_context(self.worker.idle_guard()):
                    raise ResetBusy("Document processing is active. Try again after it completes.")
                if self.ingestion is not None and not stack.enter_context(self.ingestion.idle_guard()):
                    raise ResetBusy("A document upload is active. Try again after it completes.")

                images = None
                if scope == "all" and self.products is not None:
                    stack.enter_context(self.products.images.lock)
                    images = self.products.images.prepare_presets()
                deleted, keys = self._delete_records(scope, images)
                files_deleted, cleanup_failures = self._cleanup_files(keys, sweep_orphans=scope == "all")
                if scope == "all" and self.products is not None:
                    removed, failures = self.products.cleanup_images()
                    files_deleted += removed
                    cleanup_failures += failures
            return DemoResetResult(scope, deleted, files_deleted, cleanup_failures)
        finally:
            self._reset_lock.release()
