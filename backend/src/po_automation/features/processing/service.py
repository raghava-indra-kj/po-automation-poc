"""MySQL-backed processing queue, retry lifecycle and attempt history."""

from collections.abc import Callable, Iterable
from datetime import UTC, datetime, timedelta
from typing import Literal, cast

from sqlalchemy import func, select
from sqlalchemy.dialects.mysql import insert as mysql_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from ...infra.database.models.processing import ProcessingAttempt, ProcessingJob
from .contracts import (
    STAGES,
    CommitStageSuccess,
    CommitStageTransition,
    JobLease,
    ProcessingFailure,
    Stage,
    StageResult,
)


def utc_database_now() -> datetime:
    """Naive UTC for MySQL DATETIME columns (which do not carry timezone)."""
    return datetime.now(UTC).replace(tzinfo=None)


class InvalidJobState(Exception):
    """An action conflicts with the current state of a processing job."""


class ProcessingService:
    """Short transactions around every queue transition; never hold one over I/O."""

    def __init__(
        self,
        session_factory: sessionmaker[Session],
        *,
        max_attempts: int = 3,
        lease_seconds: int = 300,
        clock: Callable[[], datetime] = utc_database_now,
    ) -> None:
        if not 1 <= max_attempts <= 100:
            raise ValueError("max_attempts must be between 1 and 100")
        if lease_seconds < 15:
            raise ValueError("lease_seconds must be at least 15")
        self.session_factory = session_factory
        self.max_attempts = max_attempts
        self.lease_seconds = lease_seconds
        self.clock = clock
        self._failure_hooks: dict[Stage, CommitStageTransition] = {}
        self._retry_hooks: dict[Stage, CommitStageTransition] = {}

    def register_transitions(
        self, stage: Stage, *, on_failure: CommitStageTransition | None, on_retry: CommitStageTransition | None
    ) -> None:
        """Register transaction-local stage hooks before starting the worker."""
        if stage not in STAGES:
            raise ValueError("Unknown processing stage.")
        if on_failure is not None:
            self._failure_hooks[stage] = on_failure
        if on_retry is not None:
            self._retry_hooks[stage] = on_retry

    @staticmethod
    def _validate_subject(stage: Stage, mail_message_id: int | None, source_document_id: int | None) -> None:
        if stage not in STAGES:
            raise ValueError("Unknown processing stage.")
        if stage == "FETCH_MESSAGE":
            if mail_message_id is None or source_document_id is not None:
                raise ValueError("FETCH_MESSAGE requires an email message ID only.")
        elif source_document_id is None or mail_message_id is not None:
            raise ValueError(f"{stage} requires a source document ID only.")
        if mail_message_id is not None and mail_message_id < 1:
            raise ValueError("Message ID must be positive.")
        if source_document_id is not None and source_document_id < 1:
            raise ValueError("Document ID must be positive.")

    def enqueue_in_session(
        self,
        session: Session,
        stage: Stage,
        *,
        mail_message_id: int | None = None,
        source_document_id: int | None = None,
    ) -> ProcessingJob:
        """Idempotently register work in the caller's transaction.

        Can be called from an ingestion transaction or a handler's commit_success.
        A savepoint protects the parent transaction if another caller won the
        unique (subject, stage) insertion race.
        """
        self._validate_subject(stage, mail_message_id, source_document_id)
        subject = (
            ProcessingJob.mail_message_id == mail_message_id
            if mail_message_id is not None
            else ProcessingJob.source_document_id == source_document_id
        )
        existing = session.scalar(select(ProcessingJob).where(subject, ProcessingJob.stage == stage))
        if existing is not None:
            return existing

        if session.get_bind().dialect.name == "mysql":
            # The initial SELECT can race another email or manual ingestion.
            # MySQL's atomic upsert is safe even at REPEATABLE READ; the
            # locking SELECT below sees the committed winner, unlike a
            # subsequent snapshot read after a duplicate-key exception.
            stmt = mysql_insert(ProcessingJob).values(
                mail_message_id=mail_message_id,
                source_document_id=source_document_id,
                stage=stage,
                status="PENDING",
                attempt_count=0,
                max_attempts=self.max_attempts,
                next_attempt_at=self.clock(),
            )
            session.execute(stmt.on_duplicate_key_update(id=ProcessingJob.id))
            winner = session.scalar(
                select(ProcessingJob).where(subject, ProcessingJob.stage == stage).with_for_update()
            )
            if winner is None:
                raise RuntimeError("Unable to locate enqueued processing job.")
            return winner

        # The SQLite surrogate used in offline tests has no MySQL upsert.
        try:
            with session.begin_nested():
                job = ProcessingJob(
                    mail_message_id=mail_message_id,
                    source_document_id=source_document_id,
                    stage=stage,
                    status="PENDING",
                    attempt_count=0,
                    max_attempts=self.max_attempts,
                    next_attempt_at=self.clock(),
                )
                session.add(job)
                session.flush()
        except IntegrityError:
            # The uniqueness constraint may have been won concurrently. Do not
            # restart an existing job or lose earlier attempt history.
            existing = session.scalar(select(ProcessingJob).where(subject, ProcessingJob.stage == stage))
            if existing is None:
                raise
            return existing
        return job

    def enqueue(
        self,
        stage: Stage,
        *,
        mail_message_id: int | None = None,
        source_document_id: int | None = None,
    ) -> ProcessingJob:
        with self.session_factory.begin() as session:
            job = self.enqueue_in_session(
                session,
                stage,
                mail_message_id=mail_message_id,
                source_document_id=source_document_id,
            )
        return job

    def claim_due(self, stages: Iterable[Stage]) -> JobLease | None:
        """Atomically claim one due job with MySQL row-level SKIP LOCKED."""
        active_stages = frozenset(stages)
        if not active_stages:
            return None  # A stage without a registered handler must stay pending.
        if not active_stages.issubset(STAGES):
            raise ValueError("Unrecognized stage handler.")

        now = self.clock()
        with self.session_factory.begin() as session:
            job = session.scalar(
                select(ProcessingJob)
                .where(
                    ProcessingJob.stage.in_(active_stages),
                    ProcessingJob.status.in_(("PENDING", "RETRY_WAIT")),
                    ProcessingJob.next_attempt_at <= now,
                    ProcessingJob.attempt_count < ProcessingJob.max_attempts,
                )
                .order_by(ProcessingJob.next_attempt_at, ProcessingJob.id)
                .limit(1)
                .with_for_update(skip_locked=True)
            )
            if job is None:
                return None

            job.attempt_count += 1
            job.status = "RUNNING"
            job.lease_expires_at = now + timedelta(seconds=self.lease_seconds)
            job.completed_at = None
            session.add(ProcessingAttempt(job=job, attempt_number=job.attempt_count, status="RUNNING", started_at=now))
            session.flush()
            lease = JobLease(
                job_id=job.id,
                attempt_number=job.attempt_count,
                stage=cast(Stage, job.stage),
                mail_message_id=job.mail_message_id,
                source_document_id=job.source_document_id,
            )
        return lease

    @staticmethod
    def _owns_lease(job: ProcessingJob | None, lease: JobLease, now: datetime) -> bool:
        return bool(
            job is not None
            and job.status == "RUNNING"
            and job.attempt_count == lease.attempt_number
            and job.stage == lease.stage
            and job.lease_expires_at is not None
            and job.lease_expires_at > now
        )

    @staticmethod
    def _duration_ms(started_at: datetime, now: datetime) -> int:
        return max(0, int((now - started_at).total_seconds() * 1000))

    @staticmethod
    def _retry_delay(attempt_count: int) -> timedelta:
        # Three initial attempts: immediately, 30 seconds, then 2 minutes.
        return timedelta(seconds=30 if attempt_count == 1 else 120)

    def _mark_failed(
        self, job: ProcessingJob, attempt: ProcessingAttempt | None, failure: ProcessingFailure, now: datetime
    ) -> None:
        if attempt is not None:
            attempt.status = "FAILED"
            attempt.finished_at = now
            attempt.error_code = failure.code
            attempt.error_message = failure.message
            if job.stage == "EXTRACT":
                attempt.raw_ai_response = failure.raw_ai_response
                attempt.error_details = failure.error_details
            attempt.is_retryable = failure.retryable
            attempt.http_status = failure.http_status
            attempt.provider = failure.provider
            attempt.model = failure.model
            attempt.provider_request_id = failure.provider_request_id
            attempt.duration_ms = self._duration_ms(attempt.started_at, now)

        job.last_error_code = failure.code
        job.last_error_message = failure.message
        job.lease_expires_at = None
        if failure.retryable and job.attempt_count < job.max_attempts:
            job.status = "RETRY_WAIT"
            job.next_attempt_at = now + self._retry_delay(job.attempt_count)
            job.completed_at = None
        else:
            job.status = "FAILED"
            job.completed_at = now

    def complete_failure(self, lease: JobLease, failure: ProcessingFailure) -> bool:
        """Record a failure, scheduling only retryable failures within budget."""
        now = self.clock()
        with self.session_factory.begin() as session:
            job = session.scalar(select(ProcessingJob).where(ProcessingJob.id == lease.job_id).with_for_update())
            if not self._owns_lease(job, lease, now):
                return False
            assert job is not None
            attempt = session.scalar(
                select(ProcessingAttempt)
                .where(ProcessingAttempt.job_id == job.id, ProcessingAttempt.attempt_number == lease.attempt_number)
                .with_for_update()
            )
            if attempt is None or attempt.status != "RUNNING":
                raise RuntimeError("Active processing attempt is missing.")
            self._mark_failed(job, attempt, failure, now)
            hook = self._failure_hooks.get(cast(Stage, job.stage))
            if hook is not None:
                hook(session, job)
        return True

    def complete_success(
        self,
        lease: JobLease,
        result: StageResult,
        *,
        commit_success: CommitStageSuccess | None = None,
    ) -> bool:
        """Commit the business result and job completion atomically."""
        now = self.clock()
        with self.session_factory.begin() as session:
            job = session.scalar(select(ProcessingJob).where(ProcessingJob.id == lease.job_id).with_for_update())
            if not self._owns_lease(job, lease, now):
                return False
            assert job is not None
            attempt = session.scalar(
                select(ProcessingAttempt)
                .where(ProcessingAttempt.job_id == job.id, ProcessingAttempt.attempt_number == lease.attempt_number)
                .with_for_update()
            )
            if attempt is None or attempt.status != "RUNNING":
                raise RuntimeError("Active processing attempt is missing.")

            if commit_success is not None:
                commit_success(session, lease, result)

            attempt.status = "SUCCEEDED"
            attempt.finished_at = now
            attempt.duration_ms = self._duration_ms(attempt.started_at, now)
            attempt.provider = result.provider
            attempt.model = result.model
            attempt.provider_request_id = result.provider_request_id
            if job.stage == "EXTRACT":
                attempt.raw_ai_response = result.raw_ai_response
            job.status = "SUCCEEDED"
            job.lease_expires_at = None
            job.completed_at = now
            job.last_error_code = None
            job.last_error_message = None
        return True

    def recover_expired(self, *, limit: int = 100) -> int:
        """Fence crashed workers, preserve interrupted attempts and retry if allowed."""
        now = self.clock()
        with self.session_factory.begin() as session:
            jobs = session.scalars(
                select(ProcessingJob)
                .where(
                    ProcessingJob.status == "RUNNING",
                    (ProcessingJob.lease_expires_at <= now) | (ProcessingJob.lease_expires_at.is_(None)),
                )
                .order_by(ProcessingJob.id)
                .limit(limit)
                .with_for_update(skip_locked=True)
            ).all()
            for job in jobs:
                attempt = session.scalar(
                    select(ProcessingAttempt)
                    .where(ProcessingAttempt.job_id == job.id, ProcessingAttempt.attempt_number == job.attempt_count)
                    .with_for_update()
                )
                self._mark_failed(
                    job,
                    attempt if attempt is not None and attempt.status == "RUNNING" else None,
                    ProcessingFailure(
                        "processing.lease_expired",
                        "The processing worker stopped before completing this attempt.",
                        retryable=True,
                    ),
                    now,
                )
                hook = self._failure_hooks.get(cast(Stage, job.stage))
                if hook is not None:
                    hook(session, job)
        return len(jobs)

    def retry_failed(self, job_id: int) -> ProcessingJob | None:
        """Manually grant one new retry cycle, retaining all previous attempts."""
        now = self.clock()
        with self.session_factory.begin() as session:
            job = session.scalar(select(ProcessingJob).where(ProcessingJob.id == job_id).with_for_update())
            if job is None:
                return None
            if job.status != "FAILED":
                raise InvalidJobState("Only failed jobs can be retried manually.")
            if job.attempt_count + self.max_attempts > 65535:
                raise InvalidJobState("Processing attempt limit has been reached.")
            job.max_attempts = job.attempt_count + self.max_attempts
            job.status = "PENDING"
            job.next_attempt_at = now
            job.lease_expires_at = None
            job.completed_at = None
            hook = self._retry_hooks.get(cast(Stage, job.stage))
            if hook is not None:
                hook(session, job)
            session.flush()
            session.refresh(job)  # updated_at is a database-side expression; load before detaching.
        return job

    def get_job(self, job_id: int) -> tuple[ProcessingJob, list[ProcessingAttempt]] | None:
        with self.session_factory() as session:
            job = session.get(ProcessingJob, job_id)
            if job is None:
                return None
            attempts = session.scalars(
                select(ProcessingAttempt)
                .where(ProcessingAttempt.job_id == job_id)
                .order_by(ProcessingAttempt.attempt_number)
            ).all()
            return job, list(attempts)

    def list_issues(
        self,
        *,
        page: int = 1,
        page_size: int = 20,
        status: Literal["FAILED", "RETRY_WAIT"] | None = None,
    ) -> tuple[list[ProcessingJob], int]:
        with self.session_factory() as session:
            states = (status,) if status else ("FAILED", "RETRY_WAIT")
            condition = ProcessingJob.status.in_(states)
            total = session.scalar(select(func.count()).select_from(ProcessingJob).where(condition)) or 0
            rows = session.scalars(
                select(ProcessingJob)
                .where(condition)
                .order_by(ProcessingJob.updated_at.desc(), ProcessingJob.id.desc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            ).all()
            return list(rows), total
