"""Atomic public intake, file compensation, and persisted idempotency."""

import hashlib
import json
from datetime import UTC, timedelta
from threading import Lock

from fastapi import UploadFile
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError, OperationalError

from ...api.errors import ApiException
from ...core.request_references import generate_request_reference
from ...infra.database.models.contact import ContactSubmission, ContactSubmissionLimit
from ...infra.database.models.documents import SourceDocument
from ...infra.database.models.orders import PORequest
from ..documents.service import DocumentIngestionService
from ..processing.service import utc_database_now
from .catalog import choice_label, contact_catalog
from .contracts import ContactDetails, ContactForm, ContactReceipt


def submission_details(session, document_id: int) -> ContactDetails | None:
    submission = session.scalar(select(ContactSubmission).where(ContactSubmission.source_document_id == document_id))
    if submission is None:
        return None
    values = submission.payload["fields"].copy()
    values.update(submission.payload["labels"])
    values["product"] = values.get("customProduct") or values.get("product")
    permitted = {field.alias for field in ContactDetails.model_fields.values()}
    values = {key: value for key, value in values.items() if key in permitted}
    values["submittedAt"] = submission.submitted_at.replace(tzinfo=UTC)
    return ContactDetails.model_validate(values)


class ContactIntakeService:
    def __init__(self, ingestion: DocumentIngestionService, *, privacy_text: str, max_submissions: int):
        self.ingestion = ingestion
        self.factory = ingestion.session_factory
        self.privacy_text = privacy_text
        self.max_submissions = max_submissions
        self._rate_lock = Lock()

    def check_rate_limit(self, client: str) -> None:
        now = utc_database_now()
        start = now.replace(second=0, microsecond=0)
        key = hashlib.sha256(client.encode()).hexdigest()
        # The mutex avoids local contention; MySQL's row lock and unique key enforce the limit across processes.
        with self._rate_lock:
            for attempt in range(3):
                try:
                    with self.factory.begin() as session:
                        session.execute(
                            delete(ContactSubmissionLimit).where(
                                ContactSubmissionLimit.window_start < start - timedelta(minutes=2)
                            )
                        )
                        limit = session.scalar(
                            select(ContactSubmissionLimit)
                            .where(
                                ContactSubmissionLimit.client_key == key, ContactSubmissionLimit.window_start == start
                            )
                            .with_for_update()
                        )
                        if limit is None:
                            limit = ContactSubmissionLimit(client_key=key, window_start=start, request_count=1)
                            session.add(limit)
                        elif limit.request_count >= self.max_submissions:
                            raise ApiException(
                                429,
                                "Too many requests",
                                "Please wait a minute before submitting another request.",
                                "contact.rate_limited",
                            )
                        else:
                            limit.request_count += 1
                    return
                except (IntegrityError, OperationalError) as error:
                    code = error.orig.args[0] if error.orig.args else None
                    collision = code in (1062, 1205, 1213) or (
                        isinstance(error, IntegrityError) and "UNIQUE constraint" in str(error.orig)
                    )
                    if not collision or attempt == 2:
                        raise

    @staticmethod
    def _receipt(session, submission) -> ContactReceipt:
        request = session.scalar(select(PORequest).where(PORequest.source_document_id == submission.source_document_id))
        if request is None:
            raise RuntimeError("Contact submission is missing its Request.")
        return ContactReceipt.model_validate(
            {"requestReference": request.reference, "receivedAt": submission.submitted_at.replace(tzinfo=UTC)}
        )

    def _existing(self, session, key, fingerprint):
        existing = session.scalar(select(ContactSubmission).where(ContactSubmission.idempotency_key == key))
        if existing is None:
            return None
        if existing.payload_sha256 != fingerprint:
            raise ApiException(
                409,
                "Submission changed",
                "This submission was already received with different details.",
                "contact.idempotency_conflict",
            )
        return self._receipt(session, existing)

    def submit(self, upload: UploadFile, form: ContactForm, key: str) -> ContactReceipt:
        with self.ingestion.ingestion_guard():
            saved = self.ingestion.storage.save(upload)
            fields = form.model_dump(by_alias=True)
            fingerprint = hashlib.sha256(
                (json.dumps(fields, sort_keys=True, ensure_ascii=False) + saved.file_sha256).encode()
            ).hexdigest()
            keep_file = False
            try:
                with self.factory.begin() as session:
                    receipt = self._existing(session, key, fingerprint)
                    if receipt is not None:
                        return receipt
                    now = utc_database_now()
                    document = SourceDocument(
                        source="CONTACT_FORM",
                        original_filename=saved.original_filename,
                        mime_type=saved.mime_type,
                        file_size_bytes=saved.file_size_bytes,
                        storage_key=saved.storage_key,
                        file_sha256=saved.file_sha256,
                        received_at=now,
                    )
                    session.add(document)
                    session.flush()
                    for attempt in range(10):
                        request = PORequest(
                            reference=generate_request_reference(), source_document_id=document.id, status="PROCESSING"
                        )
                        try:
                            with session.begin_nested():
                                session.add(request)
                                session.flush()
                            break
                        except IntegrityError as error:
                            collision = "uq_pr_reference" in str(error.orig) or "po_requests.reference" in str(
                                error.orig
                            )
                            if not collision or attempt == 9:
                                raise
                    labels = {
                        group["key"]: choice_label(group["key"], fields.get(group["key"]))
                        for group in contact_catalog()["groups"]
                    }
                    submission = ContactSubmission(
                        source_document_id=document.id,
                        idempotency_key=key,
                        payload_sha256=fingerprint,
                        form_version=form.form_version,
                        privacy_version=form.privacy_version,
                        acknowledged_at=now,
                        submitted_at=now,
                        payload={"fields": fields, "labels": labels, "privacyAcknowledgement": self.privacy_text},
                    )
                    session.add(submission)
                    self.ingestion.processing.enqueue_in_session(session, "IDENTIFY", source_document_id=document.id)
                    session.flush()
                    receipt = self._receipt(session, submission)
                keep_file = True
                return receipt
            except IntegrityError:
                with self.factory() as session:
                    receipt = self._existing(session, key, fingerprint)
                    if receipt is not None:
                        return receipt
                raise
            finally:
                if not keep_file:
                    self.ingestion.storage.delete(saved.storage_key)
