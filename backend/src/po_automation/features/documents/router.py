"""Manual upload endpoint and document identification status."""

from dataclasses import asdict
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, File, Request, UploadFile, status

from ...api.errors import ApiException
from ...api.schema import ApiSchema
from .service import DocumentIngestionService

upload_router = APIRouter(prefix="/requests", tags=["requests"])
document_router = APIRouter(prefix="/documents", tags=["documents"])


class UploadResponse(ApiSchema):
    document_id: int
    identification_job_id: int
    status: str
    received_at: datetime


class DocumentStatusResponse(ApiSchema):
    document_id: int
    source: str
    original_filename: str | None
    mime_type: str | None
    classification: str | None
    identification_job_id: int | None
    status: str
    attempt_count: int
    last_error_code: str | None
    last_error_message: str | None
    request_id: int | None
    request_reference: str | None
    received_at: datetime
    extraction_job_id: int | None = None
    extraction_status: str | None = None
    request_status: str | None = None
    download_job_id: int | None = None
    download_status: str | None = None


def get_document_ingestion_service(request: Request) -> DocumentIngestionService:
    service: DocumentIngestionService | None = getattr(request.app.state, "document_ingestion_service", None)
    if service is None:
        raise ApiException(
            503, "Service unavailable", "MySQL document storage is not configured.", "documents.unavailable"
        )
    return service


def _utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC)


@upload_router.post("/upload", response_model=UploadResponse, status_code=status.HTTP_202_ACCEPTED)
def upload_document(
    file: Annotated[UploadFile, File(description="PDF, DOCX or XLSX purchase order candidate")],
    service: Annotated[DocumentIngestionService, Depends(get_document_ingestion_service)],
) -> UploadResponse:
    """Receive and queue identification; do not classify synchronously."""
    result = service.ingest(file)
    return UploadResponse.model_validate(
        {
            "document_id": result.document_id,
            "identification_job_id": result.identification_job_id,
            "status": result.job_status,
            "received_at": _utc(result.received_at),
        },
        by_name=True,
    )


@document_router.get("/{document_id}/status", response_model=DocumentStatusResponse)
def get_document_status(
    document_id: int,
    service: Annotated[DocumentIngestionService, Depends(get_document_ingestion_service)],
) -> DocumentStatusResponse:
    if document_id < 1:
        raise ApiException(404, "Not found", "Document was not found.", "documents.not_found")
    result = service.status(document_id)
    if result is None:
        raise ApiException(404, "Not found", "Document was not found.", "documents.not_found")
    return DocumentStatusResponse.model_validate(
        {**asdict(result), "received_at": _utc(result.received_at)},
        by_name=True,
    )
