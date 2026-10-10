"""Read-only processing diagnostics and explicit retry action."""

from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request

from ...api.errors import ApiException
from ...api.schema import ApiSchema
from ...infra.database.models.processing import ProcessingAttempt, ProcessingJob
from .service import InvalidJobState, ProcessingService

router = APIRouter(prefix="/processing", tags=["processing"])


def get_processing_service(request: Request) -> ProcessingService:
    service: ProcessingService | None = getattr(request.app.state, "processing_service", None)
    if service is None:
        raise ApiException(503, "Service unavailable", "MySQL processing is not configured.", "processing.unavailable")
    return service


def _utc(value: datetime | None) -> datetime | None:
    return value.replace(tzinfo=UTC) if value is not None else None


def _dto[T: ApiSchema](schema: type[T], **fields: object) -> T:
    """Validate internal snake_case DTO construction, retain camelCase on wire."""
    return schema.model_validate(fields, by_name=True)


class ProcessingIssue(ApiSchema):
    job_id: int
    stage: str
    status: str
    gmail_message_id: int | None
    source_document_id: int | None
    attempt_count: int
    max_attempts: int
    next_attempt_at: datetime
    last_error_code: str | None
    last_error_message: str | None
    created_at: datetime
    updated_at: datetime


class ProcessingAttemptView(ApiSchema):
    id: int
    attempt_number: int
    status: str
    started_at: datetime
    finished_at: datetime | None
    error_code: str | None
    error_message: str | None
    is_retryable: bool
    http_status: int | None
    provider: str | None
    model: str | None
    provider_request_id: str | None
    duration_ms: int | None


class ProcessingIssuePage(ApiSchema):
    items: list[ProcessingIssue]
    page: int
    page_size: int
    total: int


class ProcessingJobDetail(ProcessingIssue):
    lease_expires_at: datetime | None
    completed_at: datetime | None
    attempts: list[ProcessingAttemptView]


def _issue(job: ProcessingJob) -> ProcessingIssue:
    return _dto(
        ProcessingIssue,
        job_id=job.id,
        stage=job.stage,
        status=job.status,
        gmail_message_id=job.gmail_message_record_id,
        source_document_id=job.source_document_id,
        attempt_count=job.attempt_count,
        max_attempts=job.max_attempts,
        next_attempt_at=_utc(job.next_attempt_at),
        last_error_code=job.last_error_code,
        last_error_message=job.last_error_message,
        created_at=_utc(job.created_at),
        updated_at=_utc(job.updated_at),
    )


def _attempt(attempt: ProcessingAttempt) -> ProcessingAttemptView:
    return _dto(
        ProcessingAttemptView,
        id=attempt.id,
        attempt_number=attempt.attempt_number,
        status=attempt.status,
        started_at=_utc(attempt.started_at),
        finished_at=_utc(attempt.finished_at),
        error_code=attempt.error_code,
        error_message=attempt.error_message,
        is_retryable=attempt.is_retryable,
        http_status=attempt.http_status,
        provider=attempt.provider,
        model=attempt.model,
        provider_request_id=attempt.provider_request_id,
        duration_ms=attempt.duration_ms,
    )


@router.get("/issues", response_model=ProcessingIssuePage)
def list_issues(
    service: Annotated[ProcessingService, Depends(get_processing_service)],
    page: Annotated[int, Query(ge=1, le=10000)] = 1,
    page_size: Annotated[int, Query(alias="pageSize", ge=1, le=100)] = 20,
    status: Literal["FAILED", "RETRY_WAIT"] | None = None,
) -> ProcessingIssuePage:
    jobs, total = service.list_issues(page=page, page_size=page_size, status=status)
    return _dto(ProcessingIssuePage, items=[_issue(job) for job in jobs], page=page, page_size=page_size, total=total)


@router.get("/jobs/{job_id}", response_model=ProcessingJobDetail)
def get_job(job_id: int, service: Annotated[ProcessingService, Depends(get_processing_service)]) -> ProcessingJobDetail:
    found = service.get_job(job_id)
    if found is None:
        raise ApiException(404, "Not found", "Processing job was not found.", "processing.not_found")
    job, attempts = found
    summary = _issue(job)
    return _dto(
        ProcessingJobDetail,
        **summary.model_dump(),
        lease_expires_at=_utc(job.lease_expires_at),
        completed_at=_utc(job.completed_at),
        attempts=[_attempt(attempt) for attempt in attempts],
    )


@router.post("/jobs/{job_id}/retry", response_model=ProcessingIssue)
def retry_job(job_id: int, service: Annotated[ProcessingService, Depends(get_processing_service)]) -> ProcessingIssue:
    try:
        job = service.retry_failed(job_id)
    except InvalidJobState as exc:
        raise ApiException(409, "Conflict", str(exc), "processing.invalid_state") from exc
    if job is None:
        raise ApiException(404, "Not found", "Processing job was not found.", "processing.not_found")
    return _issue(job)
