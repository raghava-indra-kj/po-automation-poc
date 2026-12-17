"""Stage-specific contracts for durable work with atomic success transitions."""

import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

from sqlalchemy.orm import Session

from ...infra.database.models.processing import ProcessingJob

# Customer emails reuse the durable job queue, one stage per email, keyed by the request's source document.
type Stage = Literal[
    "FETCH_MESSAGE", "DOWNLOAD", "IDENTIFY", "EXTRACT", "EMAIL_RECEIVED", "EMAIL_DISCREPANCY", "EMAIL_DECISION"
]
type JobStatus = Literal["PENDING", "RUNNING", "RETRY_WAIT", "SUCCEEDED", "FAILED"]

STAGES: frozenset[str] = frozenset(
    {"FETCH_MESSAGE", "DOWNLOAD", "IDENTIFY", "EXTRACT", "EMAIL_RECEIVED", "EMAIL_DISCREPANCY", "EMAIL_DECISION"}
)
_ERROR_CODE = re.compile(r"[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+")


@dataclass(frozen=True, slots=True)
class JobLease:
    """Claimed execution identity; attempt_number fences out expired workers."""

    job_id: int
    attempt_number: int
    stage: Stage
    mail_message_id: int | None
    source_document_id: int | None


@dataclass(frozen=True, slots=True)
class StageResult:
    """Transient stage result and optional extraction diagnostics."""

    payload: object | None = None
    provider: str | None = None
    model: str | None = None
    provider_request_id: str | None = None
    raw_ai_response: str | None = None


class ProcessingFailure(Exception):
    """Known failure with a deliberately sanitized persistent message.

    The public message stays sanitized. Extraction diagnostics are stored separately.
    """

    def __init__(
        self,
        code: str,
        message: str,
        *,
        retryable: bool,
        http_status: int | None = None,
        provider: str | None = None,
        model: str | None = None,
        provider_request_id: str | None = None,
        raw_ai_response: str | None = None,
        error_details: dict[str, object] | None = None,
    ) -> None:
        if len(code) > 100 or not _ERROR_CODE.fullmatch(code):
            raise ValueError("Failure codes must be short, namespaced, lowercase identifiers.")
        if not message or len(message) > 500 or any(c in message for c in "\r\n\x00"):
            raise ValueError("Failure messages must be short sanitized single-line descriptions.")
        if http_status is not None and not 100 <= http_status <= 599:
            raise ValueError("Invalid HTTP status.")
        super().__init__(message)
        self.code = code
        self.message = message
        self.retryable = retryable
        self.http_status = http_status
        self.provider = provider
        self.model = model
        self.provider_request_id = provider_request_id
        self.raw_ai_response = raw_ai_response
        self.error_details = error_details


# External calls belong in execute (outside database transactions). Successful
# business writes and next-stage scheduling belong in commit_success, within the
# same transaction as the job's SUCCEEDED state update.
type ExecuteStage = Callable[[JobLease], StageResult]
type CommitStageSuccess = Callable[[Session, JobLease, StageResult], None]
type AfterStageSuccess = Callable[[JobLease, StageResult], None]
type DiscardStageResult = Callable[[StageResult], None]
type CommitStageTransition = Callable[[Session, ProcessingJob], None]


@dataclass(frozen=True, slots=True)
class StageHandler:
    execute: ExecuteStage
    commit_success: CommitStageSuccess | None = None
    after_success: AfterStageSuccess | None = None
    discard_result: DiscardStageResult | None = None
    on_failure: CommitStageTransition | None = None
    on_retry: CommitStageTransition | None = None
