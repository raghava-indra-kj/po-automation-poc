"""Public catalogue and submission receipt, with no public contact lookup endpoint."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, Header, Request, UploadFile
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from ...api.errors import ApiException
from .catalog import contact_catalog
from .contracts import ContactForm, ContactReceipt, FormVersionChanged, privacy_version
from .service import ContactIntakeService

router = APIRouter(tags=["contact-intake"])


def availability(request: Request) -> bool:
    settings = request.app.state.settings
    return bool(
        settings.contact_enabled
        and request.app.state.contact_intake_service is not None
        and (settings.processing_enabled or settings.environment == "testing")
        and (settings.environment != "production" or settings.contact_gateway_protected)
    )


def get_intake(request: Request) -> ContactIntakeService:
    if not availability(request):
        raise ApiException(
            503,
            "Service unavailable",
            "Order requests are temporarily unavailable. Please try again later.",
            "contact.unavailable",
        )
    service = request.app.state.contact_intake_service
    service.check_rate_limit(request.client.host if request.client else "unknown")
    return service


@router.get("/contact-form/options")
def options(request: Request):
    settings = request.app.state.settings
    return JSONResponse(
        {
            **contact_catalog(),
            "privacyVersion": privacy_version(settings.contact_privacy_text),
            "privacyText": settings.contact_privacy_text,
            "country": "IN",
            "supplierName": settings.contact_supplier_name,
            "maxUploadBytes": settings.document_max_upload_bytes,
            "available": availability(request),
        },
        headers={"Cache-Control": "no-cache"},
    )


@router.post("/contact-submissions", response_model=ContactReceipt, status_code=202)
def submit(
    request: Request,
    service: Annotated[ContactIntakeService, Depends(get_intake)],
    file: Annotated[UploadFile, File()],
    metadata: Annotated[str, Form(max_length=24000)],
    idempotency_key: Annotated[UUID, Header(alias="Idempotency-Key")],
):
    origin = request.headers.get("origin")
    if origin and origin.rstrip("/") not in {
        str(request.base_url).rstrip("/"),
        *request.app.state.settings.cors_origins,
    }:
        raise ApiException(
            403, "Invalid origin", "Submit the request from the order request page.", "contact.invalid_origin"
        )
    try:
        form = ContactForm.model_validate_json(
            metadata, context={"privacy_version": privacy_version(request.app.state.settings.contact_privacy_text)}
        )
    except ValidationError as error:
        if any(isinstance(item.get("ctx", {}).get("error"), FormVersionChanged) for item in error.errors()):
            raise ApiException(
                422, "Form updated", "Refresh the form and acknowledge the updated details.", "contact.form_changed"
            ) from error
        fields = [str(item["loc"][0]) for item in error.errors() if item["loc"]]
        raise ApiException(
            422,
            "Invalid details",
            "Check the contact details and selections, then try again.",
            "contact.invalid_details",
            data={"fields": fields},
        ) from error
    return service.submit(file, form, str(idempotency_key))
