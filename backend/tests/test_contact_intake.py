"""Real intake transactions and worker transitions, using isolated storage and offline AI."""

import json
from uuid import uuid4

import pytest
from document_fixtures import pdf_bytes
from sqlalchemy import func, select
from test_po_ai_pipeline import sample_po
from test_po_review_api import application as review_application

from po_automation.api.errors import ApiException
from po_automation.features.contact.catalog import contact_catalog
from po_automation.features.contact.contracts import PRIVACY_VERSION
from po_automation.features.contact.service import ContactIntakeService
from po_automation.infra.database.models.contact import ContactSubmission
from po_automation.infra.database.models.documents import SourceDocument
from po_automation.infra.database.models.orders import PORequest
from po_automation.infra.database.models.processing import ProcessingJob

base_application = review_application


@pytest.fixture
def application(base_application):
    base_application[2].state.settings.environment = "testing"
    return base_application


def form(**changes):
    return {
        "firstName": "Priya",
        "lastName": "Nair",
        "businessEmail": "priya@example.com",
        "phone": "+91 98765 43210",
        "companyName": "Vardhan Components",
        "country": "IN",
        "privacyAccepted": True,
        "formVersion": contact_catalog()["version"],
        "privacyVersion": PRIVACY_VERSION,
        **changes,
    }


def submit(application, data=None, *, key=None, blob=None, **headers):
    return application[0].post(
        "/api/v1/contact-submissions",
        headers={"Idempotency-Key": key or str(uuid4()), **headers},
        data={"metadata": json.dumps(data or form())},
        files={"file": ("order.pdf", blob or pdf_bytes(), "application/pdf")},
    )


def count(factory, model):
    with factory() as session:
        return session.scalar(select(func.count()).select_from(model))


def test_catalogue_is_public_static_and_has_complete_dependencies(application):
    response = application[0].get("/api/v1/contact-form/options")
    assert response.status_code == 200 and response.json()["available"]
    groups = {group["key"]: group for group in response.json()["groups"]}
    assert {key: len(group["options"]) for key, group in groups.items()} == {
        "department": 14,
        "jobTitle": 63,
        "organisationSize": 8,
        "industry": 17,
        "marketSegment": 120,
        "productCategory": 17,
        "product": 231,
    }
    for group in groups.values():
        if group["parentKey"]:
            parent_values = {option["value"] for option in groups[group["parentKey"]]["options"]}
            assert all(option["parentValue"] in parent_values for option in group["options"])
    assert "apiKey" not in response.text and "gmail" not in response.text


def test_intake_is_immediate_and_metadata_survives_review_and_acceptance(application):
    client, factory, app, ai = application
    receipt = submit(application, form(message="Call before delivery", streetAddress="Example Street")).json()
    reference = receipt["requestReference"]
    request = client.get(f"/api/v1/requests/{reference}").json()
    assert request["status"] == "PROCESSING" and request["document"]["source"] == "CONTACT_FORM"
    assert request["po"]["buyer"]["name"] is None
    assert request["contactSubmission"]["companyName"] == "Vardhan Components"
    assert client.get(f"/api/v1/requests/{reference}/document").status_code == 200
    assert client.get("/api/v1/requests?source=CONTACT_FORM").json()["total"] == 1
    ai.responses.extend([{"classification": "PO"}, sample_po()])
    assert app.state.processing_worker.run_once() and app.state.processing_worker.run_once()
    ready = client.get(f"/api/v1/requests/{reference}").json()
    assert ready["status"] == "PENDING_REVIEW" and ready["po"]["buyer"]["name"] == "Demo Salons"
    assert ready["contactSubmission"] == request["contactSubmission"]
    assert client.patch(f"/api/v1/requests/{reference}", json={"notes": "Staff correction"}).status_code == 200
    order_id = client.post(f"/api/v1/requests/{reference}/accept").json()["purchaseOrderId"]
    assert client.get(f"/api/v1/purchase-orders/{order_id}").json()["contactSubmission"] == ready["contactSubmission"]
    assert count(factory, ContactSubmission) == 1


def test_repeated_submission_key_returns_same_receipt_and_cleans_unused_file(application):
    client, factory, app, _ = application
    key = str(uuid4())
    first = submit(application, key=key)
    second = submit(application, key=key)
    assert first.status_code == second.status_code == 202 and first.json() == second.json()
    for model in (ContactSubmission, SourceDocument, PORequest, ProcessingJob):
        assert count(factory, model) == 1
    assert len(list(app.state.document_ingestion_service.storage.root.glob("uploads/*.pdf"))) == 1
    assert submit(application, form(companyName="Changed"), key=key).status_code == 409
    assert count(factory, ContactSubmission) == 1


@pytest.mark.parametrize(
    "changes",
    [
        {"firstName": " "},
        {"businessEmail": "bad email"},
        {"phone": "hello"},
        {"companyName": "x" * 256},
        {"privacyAccepted": False},
        {"privacyAccepted": 1},
        {"formVersion": "old"},
        {"privacyVersion": "old"},
        {"industry": "invented"},
        {"jobTitle": "invented"},
        {"unexpected": "field"},
    ],
)
def test_invalid_form_never_creates_data_or_files(application, changes):
    _, factory, app, _ = application
    assert submit(application, form(**changes)).status_code == 422
    assert count(factory, SourceDocument) == 0
    assert not list(app.state.document_ingestion_service.storage.root.glob("uploads/*.pdf"))


def test_dependent_options_are_validated_and_labels_are_snapshotted(application):
    groups = {group["key"]: group for group in contact_catalog()["groups"]}
    job = groups["jobTitle"]["options"][0]
    assert submit(application, form(jobTitle=job["value"])).status_code == 422
    valid = form(department=job["parentValue"], jobTitle=job["value"])
    response = submit(application, valid)
    assert response.status_code == 202
    reference = response.json()["requestReference"]
    assert application[0].get(f"/api/v1/requests/{reference}").json()["contactSubmission"]["jobTitle"] == job["label"]


def test_non_po_and_terminal_identification_failure_show_failed_request(application):
    client, _, app, ai = application
    reference = submit(application).json()["requestReference"]
    ai.responses.append({"classification": "NOT_PO"})
    assert app.state.processing_worker.run_once()
    failed = client.get(f"/api/v1/requests/{reference}").json()
    assert failed["status"] == "FAILED" and failed["extraction"]["lastErrorCode"] == "contact.not_po"
    assert failed["contactSubmission"]["businessEmail"] == "priya@example.com"
    assert client.get(f"/api/v1/requests/{reference}/document").status_code == 200


def test_invalid_pdf_and_database_failure_are_compensated(application, monkeypatch):
    _, factory, app, _ = application
    assert submit(application, blob=b"not a PDF").status_code == 422
    monkeypatch.setattr(
        app.state.processing_service,
        "enqueue_in_session",
        lambda *args, **kwargs: (_ for _ in ()).throw(RuntimeError("offline")),
    )
    assert submit(application).status_code == 500
    assert count(factory, ContactSubmission) == count(factory, SourceDocument) == count(factory, PORequest) == 0
    assert not list(app.state.document_ingestion_service.storage.root.glob("uploads/*.pdf"))


def test_public_api_rejects_untrusted_origin_and_requires_idempotency(application):
    assert submit(application, Origin="https://untrusted.example").status_code == 403
    assert submit(application, key="bad-key").status_code == 422
    assert application[0].get("/api/v1/contact-submissions").status_code == 405


def test_production_intake_requires_protected_staff_gateway(application):
    client, _, app, _ = application
    app.state.settings.environment = "production"
    app.state.settings.processing_enabled = True
    assert not client.get("/api/v1/contact-form/options").json()["available"]
    assert submit(application).status_code == 503
    app.state.settings.contact_gateway_protected = True
    assert submit(application).status_code == 202


def test_reset_removes_contact_metadata_and_stored_documents(application):
    client, factory, app, _ = application
    assert submit(application).status_code == 202
    app.state.demo_reset_service.reset("all")
    assert count(factory, ContactSubmission) == count(factory, SourceDocument) == 0
    assert not list(app.state.document_ingestion_service.storage.root.glob("uploads/*.pdf"))


def test_rate_limit_is_persisted_across_service_instances_and_returns_retry_header(application):
    client, _, app, _ = application
    service = app.state.contact_intake_service
    service.max_submissions = 1
    assert submit(application).status_code == 202
    limited = submit(application)
    assert limited.status_code == 429 and limited.headers["retry-after"] == "60"
    peer = ContactIntakeService(
        app.state.document_ingestion_service, privacy_text=app.state.settings.contact_privacy_text, max_submissions=1
    )
    with pytest.raises(ApiException) as error:
        peer.check_rate_limit("testclient")
    assert error.value.status_code == 429
    peer.check_rate_limit("another-client")


def test_upload_body_limit_rejects_oversize_before_storage(application):
    client, factory, app, _ = application
    response = client.post("/api/v1/contact-submissions", content=b"x", headers={"Content-Length": "999999999"})
    assert response.status_code == 413
    assert count(factory, SourceDocument) == 0


def test_upload_body_limit_counts_chunked_body_without_content_length(application):
    client, factory, app, _ = application
    maximum = app.state.settings.document_max_upload_bytes

    def body():
        yield b'--upload\r\nContent-Disposition: form-data; name="file"; filename="order.pdf"\r\nContent-Type: application/pdf\r\n\r\n'
        for _ in range(maximum // 65536 + 2):
            yield b"x" * 65536
        yield b"\r\n--upload--\r\n"

    response = client.post(
        "/api/v1/contact-submissions",
        content=body(),
        headers={"Content-Type": "multipart/form-data; boundary=upload", "Idempotency-Key": str(uuid4())},
    )
    assert response.status_code == 413
    assert count(factory, SourceDocument) == 0
    assert not list(app.state.document_ingestion_service.storage.root.glob("uploads/*.pdf"))


def test_privacy_acknowledgement_is_versioned_and_stored_with_submission(application):
    client, factory, app, _ = application
    submit(application)
    with factory() as session:
        snapshot = session.scalar(select(ContactSubmission))
        assert snapshot.privacy_version == PRIVACY_VERSION
        assert snapshot.payload["privacyAcknowledgement"] == app.state.settings.contact_privacy_text
    app.state.settings.contact_privacy_text = "A new approved statement."
    assert submit(application).json()["code"] == "contact.form_changed"
