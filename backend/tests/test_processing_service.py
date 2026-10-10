"""Persistent processing state transitions, retries, leases and attempt history."""

from datetime import datetime, timedelta

import pytest
from processing_fixtures import create_gmail_message, processing_test_database, seeded_document
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from po_automation.features.processing import JobLease, ProcessingFailure, ProcessingService, StageResult
from po_automation.features.processing.service import InvalidJobState
from po_automation.infra.database.models.processing import ProcessingJob


class ControlledClock:
    def __init__(self) -> None:
        self.now = datetime(2026, 10, 9, 10, 0)

    def __call__(self) -> datetime:
        return self.now

    def advance(self, seconds: int) -> None:
        self.now += timedelta(seconds=seconds)


@pytest.fixture
def backend():
    engine, factory = processing_test_database()
    clock = ControlledClock()
    service = ProcessingService(factory, max_attempts=3, lease_seconds=60, clock=clock)
    yield service, factory, clock
    engine.dispose()


def test_enqueue_is_idempotent_and_validates_stage_subject(backend) -> None:
    service, factory, _ = backend
    with seeded_document(factory) as document_id:
        first = service.enqueue("IDENTIFY", source_document_id=document_id)
        second = service.enqueue("IDENTIFY", source_document_id=document_id)
        third = service.enqueue("EXTRACT", source_document_id=document_id)
        assert first.id == second.id
        assert first.id != third.id
        assert first.status == "PENDING"
        with pytest.raises(ValueError, match="requires a source document"):
            service.enqueue("IDENTIFY", gmail_message_record_id=1)
        with pytest.raises(ValueError, match="Gmail message ID"):
            service.enqueue("FETCH_MESSAGE", source_document_id=document_id)

    message_id = create_gmail_message(factory)
    job = service.enqueue("FETCH_MESSAGE", gmail_message_record_id=message_id)
    assert job.gmail_message_record_id == message_id
    with factory() as session:
        assert session.scalar(select(func.count()).select_from(ProcessingJob)) == 3


def test_success_commits_attempt_and_metadata_without_payload(backend) -> None:
    service, factory, _ = backend
    with seeded_document(factory) as document_id:
        job = service.enqueue("IDENTIFY", source_document_id=document_id)
        assert service.claim_due(()) is None
        lease = service.claim_due(("IDENTIFY",))
        assert lease == JobLease(job.id, 1, "IDENTIFY", None, document_id)
        assert service.claim_due(("IDENTIFY",)) is None
        result = StageResult(
            payload={"secret": "must-not-save"}, provider="mock", model="test-model", provider_request_id="abc"
        )
        assert service.complete_success(lease, result)
        assert not service.complete_success(lease, result)
        found = service.get_job(job.id)
        assert found is not None
        saved, attempts = found
        assert saved.status == "SUCCEEDED"
        assert saved.completed_at is not None
        assert saved.lease_expires_at is None
        assert len(attempts) == 1
        assert attempts[0].status == "SUCCEEDED"
        assert attempts[0].provider == "mock"
        assert attempts[0].model == "test-model"
        assert attempts[0].provider_request_id == "abc"
        assert attempts[0].error_details is None
        assert attempts[0].error_message is None


def test_retry_backoff_preserves_history_and_only_failed_stage_retries(backend) -> None:
    service, factory, clock = backend
    with seeded_document(factory) as document_id:
        identify = service.enqueue("IDENTIFY", source_document_id=document_id)
        extract = service.enqueue("EXTRACT", source_document_id=document_id)

        lease1 = service.claim_due(("EXTRACT",))
        assert lease1 is not None
        assert lease1.job_id == extract.id
        failure = ProcessingFailure(
            "ai.rate_limit", "Provider rate limit.", retryable=True, http_status=429, provider="mock"
        )
        assert service.complete_failure(lease1, failure)
        assert service.claim_due(("EXTRACT",)) is None
        assert service.claim_due(("IDENTIFY",)).job_id == identify.id
        issues, count = service.list_issues()
        assert count == 1 and issues[0].status == "RETRY_WAIT"
        clock.advance(30)
        lease2 = service.claim_due(("EXTRACT",))
        assert lease2 is not None and lease2.attempt_number == 2
        assert service.complete_failure(lease2, failure)
        clock.advance(119)
        assert service.claim_due(("EXTRACT",)) is None
        clock.advance(1)
        lease3 = service.claim_due(("EXTRACT",))
        assert lease3 is not None and lease3.attempt_number == 3
        assert service.complete_failure(lease3, failure)
        assert service.claim_due(("EXTRACT",)) is None
        saved, attempts = service.get_job(extract.id)
        assert saved.status == "FAILED"
        assert saved.attempt_count == 3
        assert saved.last_error_code == "ai.rate_limit"
        assert [a.attempt_number for a in attempts] == [1, 2, 3]
        assert [a.http_status for a in attempts] == [429] * 3
        assert service.list_issues(status="FAILED")[1] == 1


def test_permanent_failure_requires_manual_retry(backend) -> None:
    service, factory, _ = backend
    with seeded_document(factory) as document_id:
        job = service.enqueue("IDENTIFY", source_document_id=document_id)
        lease = service.claim_due(("IDENTIFY",))
        assert lease is not None
        service.complete_failure(lease, ProcessingFailure("document.invalid", "Unsupported document.", retryable=False))
        pending = service.enqueue("EXTRACT", source_document_id=document_id)
        with pytest.raises(InvalidJobState):
            service.retry_failed(pending.id)
        retried = service.retry_failed(job.id)
        assert retried is not None and retried.status == "PENDING"
        assert retried.max_attempts == 4
        lease = service.claim_due(("IDENTIFY",))
        assert lease is not None and lease.attempt_number == 2
        assert service.complete_success(lease, StageResult())
        _, attempts = service.get_job(job.id)
        assert [a.status for a in attempts] == ["FAILED", "SUCCEEDED"]
        assert service.retry_failed(99999) is None


def test_expired_lease_is_fenced_and_recovered_after_crash(backend) -> None:
    service, factory, clock = backend
    with seeded_document(factory) as document_id:
        job = service.enqueue("IDENTIFY", source_document_id=document_id)
        first = service.claim_due(("IDENTIFY",))
        assert first is not None
        clock.advance(61)
        assert service.recover_expired() == 1
        assert service.recover_expired() == 0
        assert not service.complete_success(first, StageResult())
        saved, attempts = service.get_job(job.id)
        assert saved.status == "RETRY_WAIT"
        assert saved.last_error_code == "processing.lease_expired"
        assert attempts[0].status == "FAILED"
        assert attempts[0].is_retryable
        clock.advance(30)
        second = service.claim_due(("IDENTIFY",))
        assert second is not None and second.attempt_number == 2
        assert not service.complete_failure(first, ProcessingFailure("old.failure", "Stale.", retryable=False))
        assert service.complete_success(second, StageResult())
        saved, attempts = service.get_job(job.id)
        assert saved.status == "SUCCEEDED"
        assert [a.status for a in attempts] == ["FAILED", "SUCCEEDED"]


def test_expired_last_attempt_becomes_terminal_failure(backend) -> None:
    service, factory, clock = backend
    with seeded_document(factory) as document_id:
        job = service.enqueue("EXTRACT", source_document_id=document_id)
        first = service.claim_due(("EXTRACT",))
        assert first is not None
        clock.advance(61)
        service.recover_expired()
        clock.advance(30)
        second = service.claim_due(("EXTRACT",))
        assert second is not None
        clock.advance(61)
        service.recover_expired()
        clock.advance(120)
        third = service.claim_due(("EXTRACT",))
        assert third is not None
        clock.advance(61)
        assert service.recover_expired() == 1
        saved, attempts = service.get_job(job.id)
        assert saved.status == "FAILED"
        assert saved.completed_at is not None
        assert all(a.status == "FAILED" for a in attempts)


def test_atomic_success_callback_can_enqueue_next_stage(backend) -> None:
    service, factory, _ = backend
    with seeded_document(factory) as document_id:
        service.enqueue("IDENTIFY", source_document_id=document_id)
        lease = service.claim_due(("IDENTIFY",))
        assert lease is not None

        def enqueue_next(session: Session, lease: JobLease, result: StageResult) -> None:
            assert result.payload == {"classification": "PO"}
            service.enqueue_in_session(session, "EXTRACT", source_document_id=lease.source_document_id)

        assert service.complete_success(
            lease, StageResult(payload={"classification": "PO"}), commit_success=enqueue_next
        )
        following = service.claim_due(("EXTRACT",))
        assert following is not None and following.source_document_id == document_id


def test_atomic_success_callback_rollback_keeps_running_job(backend) -> None:
    service, factory, clock = backend
    with seeded_document(factory) as document_id:
        job = service.enqueue("IDENTIFY", source_document_id=document_id)
        lease = service.claim_due(("IDENTIFY",))
        assert lease is not None

        def explode(session: Session, lease: JobLease, result: StageResult) -> None:
            service.enqueue_in_session(session, "EXTRACT", source_document_id=lease.source_document_id)
            raise RuntimeError("commit hook failed")

        with pytest.raises(RuntimeError, match="commit hook failed"):
            service.complete_success(lease, StageResult(), commit_success=explode)
        saved, attempts = service.get_job(job.id)
        assert saved.status == "RUNNING"
        assert attempts[0].status == "RUNNING"
        with factory() as session:
            assert session.scalar(select(func.count()).select_from(ProcessingJob)) == 1
        clock.advance(61)
        service.recover_expired()
        assert service.get_job(job.id)[0].status == "RETRY_WAIT"


def test_issues_pagination_and_filters(backend) -> None:
    service, factory, _ = backend
    with seeded_document(factory) as document_id:
        first = service.enqueue("IDENTIFY", source_document_id=document_id)
        second = service.enqueue("EXTRACT", source_document_id=document_id)
        for stage in ("IDENTIFY", "EXTRACT"):
            lease = service.claim_due((stage,))
            service.complete_failure(
                lease,
                ProcessingFailure("test.failure", "Test failure.", retryable=stage == "EXTRACT"),
            )
        rows1, count1 = service.list_issues(page_size=1, page=1)
        rows2, count2 = service.list_issues(page_size=1, page=2)
        assert count1 == count2 == 2
        assert rows1[0].id != rows2[0].id
        retry_issues, count = service.list_issues(status="RETRY_WAIT")
        assert count == 1 and retry_issues[0].id == second.id
        failed_issues, count = service.list_issues(status="FAILED")
        assert count == 1 and failed_issues[0].id == first.id


def test_job_state_survives_reinitializing_engine_and_service(tmp_path) -> None:
    """A new application instance recovers a lease left by the previous one."""
    clock = ControlledClock()
    path = tmp_path / "persistent-jobs.sqlite"
    first_engine, first_factory = processing_test_database(path)
    with seeded_document(first_factory) as document_id:
        first_service = ProcessingService(first_factory, clock=clock, lease_seconds=60)
        job = first_service.enqueue("IDENTIFY", source_document_id=document_id)
        lease = first_service.claim_due(("IDENTIFY",))
        assert lease is not None
    first_engine.dispose()

    clock.advance(61)
    next_engine = None
    try:
        next_engine, next_factory = create_test_existing_database(path)
        next_service = ProcessingService(next_factory, clock=clock, lease_seconds=60)
        assert next_service.recover_expired() == 1
        details = next_service.get_job(job.id)
        assert details is not None
        saved, attempts = details
        assert saved.status == "RETRY_WAIT"
        assert attempts[0].error_code == "processing.lease_expired"
    finally:
        if next_engine is not None:
            next_engine.dispose()


def create_test_existing_database(path):
    """Open the same test database without recreating any tables."""
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    engine = create_engine(f"sqlite+pysqlite:///{path}", connect_args={"check_same_thread": False})
    return engine, sessionmaker(bind=engine, expire_on_commit=False, autoflush=False)


def test_enqueuing_existing_failed_job_never_resets_attempt_history(backend) -> None:
    service, factory, _ = backend
    with seeded_document(factory) as document_id:
        job = service.enqueue("IDENTIFY", source_document_id=document_id)
        lease = service.claim_due(("IDENTIFY",))
        assert lease is not None
        service.complete_failure(lease, ProcessingFailure("doc.invalid", "Cannot classify document.", retryable=False))
        again = service.enqueue("IDENTIFY", source_document_id=document_id)
        assert again.id == job.id
        assert again.status == "FAILED"
        assert again.attempt_count == 1
        assert len(service.get_job(job.id)[1]) == 1


def test_mysql_locking_sql_supports_skip_locked() -> None:
    """Offline SQL compilation check; true isolation still requires live MySQL."""
    from sqlalchemy.dialects import mysql

    statement = select(ProcessingJob).with_for_update(skip_locked=True)
    sql = str(statement.compile(dialect=mysql.dialect()))
    assert "FOR UPDATE SKIP LOCKED" in sql
