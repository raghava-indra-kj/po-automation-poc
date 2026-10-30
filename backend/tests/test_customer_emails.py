"""Customer emails: queued with the event that causes them, sent as Gmail replies through the job queue."""

import base64
import email
import json
from decimal import Decimal
from email import policy
from email.message import EmailMessage
from pathlib import Path
from typing import cast

import httpx
import pytest
from processing_fixtures import seed_sample_master_data, seeded_document
from sqlalchemy import select
from test_gmail_oauth_sync import MockGoogle, authorize, create_services
from test_po_ai_pipeline import FakeAI, sample_po

from po_automation.features.emails import templates
from po_automation.features.emails.delivery import EmailDelivery
from po_automation.features.emails.service import CustomerEmails
from po_automation.features.gmail.client import GMAIL_SCOPE, GoogleGatewayError
from po_automation.features.orders.contracts import RejectBody
from po_automation.features.orders.service import PurchaseOrderService
from po_automation.features.po_processing.service import PODocumentPipeline
from po_automation.features.processing.service import ProcessingService
from po_automation.features.resolutions.contracts import LineResolution
from po_automation.infra.database.models.emails import OutboundEmail
from po_automation.infra.database.models.gmail import GmailConnection
from po_automation.infra.database.models.orders import PORequest
from po_automation.infra.database.models.processing import ProcessingJob

SENT_PATH = "/gmail/v1/users/me/messages/send"


class MailingGoogle(MockGoogle):
    """Adds the original Message-ID header and records sent messages."""

    def __init__(self, *, send_scope_missing: bool = False, granted_scope: str | None = None) -> None:
        super().__init__()
        self.sent: list[dict] = []
        self.send_scope_missing = send_scope_missing
        self.granted_scope = granted_scope

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == SENT_PATH:
            self.calls.append(f"{request.method} {path}")
            if self.send_scope_missing:
                return httpx.Response(
                    403,
                    json={"error": {"status": "PERMISSION_DENIED", "errors": [{"reason": "insufficientPermissions"}]}},
                )
            body = json.loads(request.content)
            self.sent.append(body)
            return httpx.Response(200, json={"id": f"sent-{len(self.sent)}", "threadId": body.get("threadId")})
        if request.url.params.get("format") == "metadata":
            self.calls.append(f"{request.method} {path}")
            name = path.rsplit("/", 1)[-1]
            headers = [{"name": "Message-ID", "value": f"<{name}@buyer.example>"}]
            return httpx.Response(200, json={"id": name, "payload": {"headers": headers}})
        response = super().__call__(request)
        if (
            path == "/token"
            and self.granted_scope is not None
            and "grant_type=refresh_token" not in request.content.decode()
        ):
            data = response.json() | {"scope": self.granted_scope}
            return httpx.Response(200, json=data)
        return response

    def messages(self) -> list[EmailMessage]:
        return [
            cast(EmailMessage, email.message_from_bytes(base64.urlsafe_b64decode(entry["raw"]), policy=policy.default))
            for entry in self.sent
        ]


@pytest.fixture
def mailbox(tmp_path: Path):
    """Gmail with two messages: msg1 is identified as a PO (from buyer@example.com), msg2 is not."""
    google = MailingGoogle()
    engine, factory, _gateway, oauth, sync, worker, storage = create_services(tmp_path, google)
    emails = CustomerEmails(worker.service)
    ai = FakeAI([{"classification": "PO"}, {"classification": "NOT_PO"}, sample_po()])
    for stage, handler in PODocumentPipeline(factory, storage, worker.service, ai, emails=emails).handlers().items():
        worker.register(stage, handler)
    for stage, handler in EmailDelivery(factory, oauth).handlers().items():
        worker.register(stage, handler)
    orders = PurchaseOrderService(factory, storage, emails=emails)
    authorize(oauth)

    def receive() -> int:
        assert sync.sync().status == "SUCCEEDED"
        drain()
        with factory() as session:
            return session.scalar(select(PORequest.id))

    def drain() -> None:
        for _ in range(30):
            if not worker.run_once():
                return
        raise AssertionError("The worker did not become idle.")

    yield google, factory, orders, worker, oauth, receive, drain
    engine.dispose()


def emails_by_kind(factory) -> dict[str, OutboundEmail]:
    with factory() as session:
        return {row.kind: row for row in session.scalars(select(OutboundEmail))}


def test_matching_po_gets_received_and_accepted_replies_in_its_thread(mailbox) -> None:
    google, factory, orders, _worker, _oauth, receive, drain = mailbox
    seed_sample_master_data(factory)  # Every line matches, so there is no discrepancy email.
    request_id = receive()

    rows = emails_by_kind(factory)
    assert set(rows) == {"RECEIVED"}
    assert rows["RECEIVED"].status == "SENT"
    assert rows["RECEIVED"].sent_at is not None
    assert rows["RECEIVED"].gmail_message_id == "sent-1"

    orders.accept_request(request_id)
    drain()
    rows = emails_by_kind(factory)
    assert set(rows) == {"RECEIVED", "ACCEPTED"}
    assert rows["ACCEPTED"].status == "SENT"

    assert [entry["threadId"] for entry in google.sent] == ["thread-msg1", "thread-msg1"]
    received, accepted = google.messages()
    for message in (received, accepted):
        assert message["To"] == "buyer@example.com"
        assert message["Subject"] == "Re: Order attachment"
        assert message["In-Reply-To"] == "<msg1@buyer.example>"
        assert message["References"] == "<msg1@buyer.example>"
    with factory() as session:
        reference = session.get(PORequest, request_id).reference
    assert "We have received your purchase order" in received.get_content()
    assert reference in received.get_content()
    assert "Your purchase order D-2026-110 has been accepted." in accepted.get_content()
    assert "It was accepted as sent." in accepted.get_content()


def test_flagged_po_gets_a_discrepancy_email_and_a_rejection_with_the_reason(mailbox) -> None:
    google, factory, orders, _worker, _oauth, receive, drain = mailbox
    request_id = receive()  # No products in the master: both lines are not supplied.

    rows = emails_by_kind(factory)
    assert set(rows) == {"RECEIVED", "DISCREPANCY"}
    discrepancy = rows["DISCREPANCY"].body
    assert "While checking your purchase order D-2026-110 we found the following points:" in discrepancy
    assert "- Line 1 (HC-1N): this product is not in our catalogue." in discrepancy
    assert "- Line 2 (DEV-20): this product is not in our catalogue." in discrepancy

    orders.reject_request(request_id, RejectBody(reason="Products are not in our catalogue"))
    drain()
    rows = emails_by_kind(factory)
    assert rows["REJECTED"].status == "SENT"
    rejection = google.messages()[-1].get_content()
    assert "We are unable to accept your purchase order D-2026-110." in rejection
    assert "Reason: Products are not in our catalogue" in rejection
    assert len(google.sent) == 3


def test_missing_send_permission_asks_to_reconnect_and_the_email_can_be_retried(mailbox) -> None:
    google, factory, _orders, worker, oauth, receive, drain = mailbox
    seed_sample_master_data(factory)
    google.send_scope_missing = True
    receive()

    received = emails_by_kind(factory)["RECEIVED"]
    assert received.status == "FAILED"
    assert received.error_message == "Gmail permission is missing. Reconnect Gmail to grant it."
    with factory() as session:
        job = session.scalar(select(ProcessingJob).where(ProcessingJob.stage == "EMAIL_RECEIVED"))
        assert job.status == "FAILED"
        assert job.last_error_code == "gmail.insufficient_scope"
        assert session.scalar(select(GmailConnection.status)) == "REAUTH_REQUIRED"

    google.send_scope_missing = False
    authorize(oauth)  # Reconnecting grants the send permission.
    assert worker.service.retry_failed(job.id) is not None
    assert emails_by_kind(factory)["RECEIVED"].status == "PENDING"
    drain()
    assert emails_by_kind(factory)["RECEIVED"].status == "SENT"
    assert len(google.sent) == 1


def test_requests_without_a_sender_get_no_emails(tmp_path: Path) -> None:
    from processing_fixtures import processing_test_database

    engine, factory = processing_test_database(tmp_path / "no-sender.sqlite")
    emails = CustomerEmails(ProcessingService(factory))
    try:
        with seeded_document(factory) as document_id, factory.begin() as session:
            request = PORequest(source_document_id=document_id, status="PENDING_REVIEW")
            session.add(request)
            session.flush()
            emails.queue_received(session, request)
            request.sender_email = "buyer@example.com"  # Still no Gmail thread to reply in.
            emails.queue_received(session, request)
        with factory() as session:
            assert session.scalar(select(OutboundEmail)) is None
            assert session.scalar(select(ProcessingJob)) is None
    finally:
        engine.dispose()


def test_connecting_without_the_send_permission_is_refused(tmp_path: Path) -> None:
    google = MailingGoogle(granted_scope=f"openid email {GMAIL_SCOPE}")
    engine, factory, _gateway, oauth, _sync, _worker, _storage = create_services(tmp_path, google)
    try:
        with pytest.raises(GoogleGatewayError) as error:
            authorize(oauth)
        assert error.value.code == "gmail.invalid_token"
        with factory() as session:
            assert session.scalar(select(GmailConnection)) is None
    finally:
        engine.dispose()


def resolution(action: str, old: str | None, new: str | None, line: int = 1) -> LineResolution:
    return LineResolution.model_validate(
        {
            "id": line,
            "lineNumber": line,
            "issue": "PRICE_MISMATCH",
            "action": action,
            "field": None,
            "oldValue": old,
            "newValue": new,
            "note": "Internal: agreed with the sales team",
            "createdAt": "2026-10-30T10:00:00Z",
        }
    )


def test_accepted_email_lists_changes_but_not_kept_values_or_internal_notes() -> None:
    request = PORequest(reference="REQ-7K9M2X8P4Q6D", po_number="PO-9", email_subject="RE: Order 9")
    content = templates.accepted(
        request,
        [
            resolution("USE_OUR_PRICE", "245", "254.8"),
            resolution("KEEP_CUSTOMER_PRICE", "300", "300", line=2),
            resolution("APPLY_ROUNDED_QTY", "25", "24", line=3),
            resolution("MAP_PRODUCT", "DEV-20", "DEV-20L", line=4),
            resolution("REMOVE_LINE", "Developer", None, line=5),
            resolution("KEEP_AS_ORDERED", "7", "7", line=6),
        ],
    )
    assert content.subject == "RE: Order 9"  # An existing reply prefix is not doubled.
    assert "- Line 1: unit price changed from ₹245.00 to ₹254.80." in content.body
    assert "- Line 3: quantity changed from 25 to 24." in content.body
    assert "- Line 4: product code changed from DEV-20 to DEV-20L." in content.body
    assert "- Line 5 (Developer): removed from the order." in content.body
    assert "Line 2" not in content.body and "Line 6" not in content.body
    assert "Internal" not in content.body
    assert templates.accepted(PORequest(reference="REQ-1", po_number=None), []).subject == (
        "Purchase order accepted (REQ-1)"
    )


def test_money_uses_two_decimals_and_grouping() -> None:
    assert templates._money(Decimal("1234567.5")) == "₹1,234,567.50"
    assert templates._money(None) == "—"
