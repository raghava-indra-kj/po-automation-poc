"""Minimal background worker; handler execution runs outside database transactions."""

import logging
from collections.abc import Generator
from contextlib import contextmanager
from threading import Event, Lock, Thread

from sqlalchemy.exc import SQLAlchemyError

from .contracts import JobLease, ProcessingFailure, Stage, StageHandler, StageResult
from .service import ProcessingService

logger = logging.getLogger("po_automation.processing.worker")


class ProcessingWorker:
    """Single-thread worker; registered handlers supply real stage implementations."""

    def __init__(self, service: ProcessingService, *, poll_seconds: float = 1.0) -> None:
        if poll_seconds < 0.1:
            raise ValueError("poll_seconds must be >= 0.1")
        self.service = service
        self.poll_seconds = poll_seconds
        self._handlers: dict[Stage, StageHandler] = {}
        self._stop_event = Event()
        self._thread: Thread | None = None
        self._state_lock = Lock()
        self._execution_lock = Lock()

    def register(self, stage: Stage, handler: StageHandler) -> None:
        """Register a stage before the worker starts (future integration steps)."""
        with self._state_lock:
            if self._thread is not None:
                raise RuntimeError("Register processing handlers before starting the worker.")
            if stage in self._handlers:
                raise ValueError(f"Stage {stage} already has a handler.")
            self.service.register_transitions(stage, on_failure=handler.on_failure, on_retry=handler.on_retry)
            self._handlers[stage] = handler

    @contextmanager
    def idle_guard(self) -> Generator[bool]:
        """Hold the worker idle during destructive demo maintenance.

        Return False rather than interrupt an already-running external API call.
        """
        acquired = self._execution_lock.acquire(timeout=0.2)
        try:
            yield acquired
        finally:
            if acquired:
                self._execution_lock.release()

    def run_once(self) -> bool:
        """Execute a single stage without overlapping a demo reset."""
        with self._execution_lock:
            return self._run_once_locked()

    def _run_once_locked(self) -> bool:
        """Recover expired leases and execute at most one eligible registered job."""
        self.service.recover_expired()
        lease = self.service.claim_due(self._handlers)
        if lease is None:
            return False

        handler = self._handlers[lease.stage]
        try:
            result = handler.execute(lease)
            if not isinstance(result, StageResult):
                raise ProcessingFailure(
                    "processing.invalid_result",
                    "Processing handler returned an invalid result.",
                    retryable=False,
                )
        except ProcessingFailure as failure:
            self._finish_failure(lease, failure)
            return True
        except Exception as exc:
            logger.error("Unrecognized stage failure.", extra={"error_type": type(exc).__name__, "stage": lease.stage})
            self._finish_failure(
                lease,
                ProcessingFailure(
                    "processing.unexpected_error",
                    "The processing stage failed unexpectedly.",
                    retryable=False,
                ),
            )
            return True

        try:
            completed = self.service.complete_success(lease, result, commit_success=handler.commit_success)
            if not completed:
                self._discard_result(handler, result)
                logger.warning("Discarded expired processing result.", extra={"job_id": lease.job_id})
            elif handler.after_success is not None:
                try:
                    handler.after_success(lease, result)
                except Exception as exc:
                    # The stage is already committed; cleanup must never turn a
                    # successful classification into a failed/retried AI call.
                    logger.warning("Post-processing cleanup failed.", extra={"error_type": type(exc).__name__})
        except Exception as exc:
            self._discard_result(handler, result)
            # A failed DB/business commit does not mark the job as successful.
            # After a database outage the expired lease is handled by recovery.
            logger.error("Could not commit stage result.", extra={"error_type": type(exc).__name__})
            self._finish_failure(
                lease,
                ProcessingFailure(
                    "processing.commit_failed",
                    "Unable to save the processing result.",
                    retryable=True,
                    raw_ai_response=result.raw_ai_response,
                ),
            )
        return True

    @staticmethod
    def _discard_result(handler: StageHandler, result: StageResult) -> None:
        if handler.discard_result is not None:
            try:
                handler.discard_result(result)
            except Exception as exc:
                logger.warning("Could not discard uncommitted result.", extra={"error_type": type(exc).__name__})

    def _finish_failure(self, lease: JobLease, failure: ProcessingFailure) -> None:
        try:
            self.service.complete_failure(lease, failure)
        except SQLAlchemyError as exc:
            # Do not log SQL query parameters: they may contain business data.
            logger.error("Unable to persist processing failure.", extra={"error_type": type(exc).__name__})

    def start(self) -> None:
        with self._state_lock:
            if self._thread is not None:
                raise RuntimeError("Processing worker is already running.")
            self._stop_event.clear()
            self._thread = Thread(target=self._loop, name="po-processing-worker", daemon=True)
            self._thread.start()

    def stop(self, *, timeout: float = 5.0) -> bool:
        self._stop_event.set()
        with self._state_lock:
            thread = self._thread
        if thread is None:
            return True
        thread.join(timeout=timeout)
        stopped = not thread.is_alive()
        if stopped:
            with self._state_lock:
                self._thread = None
        return stopped

    def _loop(self) -> None:
        while not self._stop_event.is_set():
            did_work = False
            try:
                did_work = self.run_once()
            except SQLAlchemyError as exc:
                logger.error("Processing worker database error.", extra={"error_type": type(exc).__name__})
            except Exception as exc:
                # Keep the worker alive for a later retry, without logging secrets.
                logger.error("Processing worker loop error.", extra={"error_type": type(exc).__name__})
            if not did_work:
                self._stop_event.wait(self.poll_seconds)
