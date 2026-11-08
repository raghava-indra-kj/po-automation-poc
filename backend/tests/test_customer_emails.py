"""Customer emails: queued with the event that causes them, sent from the mailbox as replies through the job queue."""

from datetime import timedelta
from decimal import Decimal
from pathlib import Path

import pytest
from mail_fixtures import ADDRESS, FakeMailbox, create_services, order_email
from processing_fixtures import seed_sample_master_data, seeded_document
from sqlalchemy import select
from test_po_ai_pipeline import FakeAI, sample_po

from po_automation.features.emails import templates
from po_automation.features.emails.delivery import EmailDelivery
from po_automation.features.emails.service import CustomerEmails
from po_automation.features.mail.client import MailGatewayError
from po_automation.features.orders.contracts import RejectBody
from po_automation.features.orders.service import PurchaseOrderService
from po_automation.features.po_processing.service import PODocumentPipeline
from po_automation.features.processing.service import ProcessingService, utc_database_now
from po_automation.features.resolutions.contracts import LineResolution
from po_automation.infra.database.models.emails import OutboundEmail
from po_automation.infra.database.models.orders import PORequest
from po_automation.infra.database.models.processing import ProcessingJob


@pytest.fixture
def mailbox(tmp_path: Path):
    """Two emails: msg1 is identified as a PO (from buyer@example.com), msg2 is not."""
    inbox = FakeMailbox()
    inbox.deliver(order_email(message_id="<msg1@buyer.example>", references="<a@buyer.example> <b@buyer.example>"))
    inbox.deliver(order_email(message_id="<msg2@buyer.example>"))
    engine, factory, sync, worker, storage = create_services(tmp_path, inbox)
    emails = CustomerEmails(worker.service)
    ai = FakeAI([{"classification": "PO"}, {"classification": "NOT_PO"}, sample_po()])
    for stage, handler in PODocumentPipeline(factory, storage, worker.service, ai, emails=emails).handlers().items():
        worker.register(stage, handler)
    delivery = EmailDelivery(factory, inbox, address=ADDRESS, from_name="Henkel Order Desk")
    for stage, handler in delivery.handlers().items():
        worker.register(stage, handler)
    orders = PurchaseOrderService(factory, storage, emails=emails)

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

    yield inbox, factory, orders, worker, receive, drain
    engine.dispose()


def emails_by_kind(factory) -> dict[str, OutboundEmail]:
    with factory() as session:
        return {row.kind: row for row in session.scalars(select(OutboundEmail))}


def test_matching_po_gets_received_and_accepted_replies_in_its_conversation(mailbox) -> None:
    inbox, factory, orders, _worker, receive, drain = mailbox
    seed_sample_master_data(factory)  # Every line matches, so there is no discrepancy email.
    request_id = receive()

    rows = emails_by_kind(factory)
    assert set(rows) == {"RECEIVED"}
    assert rows["RECEIVED"].status == "SENT"
    assert rows["RECEIVED"].sent_at is not None
    assert rows["RECEIVED"].in_reply_to == "<msg1@buyer.example>"

    orders.accept_request(request_id)
    drain()
    rows = emails_by_kind(factory)
    assert set(rows) == {"RECEIVED", "ACCEPTED"}
    assert rows["ACCEPTED"].status == "SENT"

    received, accepted = inbox.sent
    assert inbox.saved == inbox.sent  # A copy of each reply is kept in the Sent folder.
    for message, row in ((received, rows["RECEIVED"]), (accepted, rows["ACCEPTED"])):
        assert message["From"] == f"Henkel Order Desk <{ADDRESS}>"
        assert message["To"] == "buyer@example.com"
        assert message["Subject"] == "Re: Order attachment"
        assert message["In-Reply-To"] == "<msg1@buyer.example>"
        assert message["References"] == "<a@buyer.example> <b@buyer.example> <msg1@buyer.example>"
        assert message["Message-ID"].endswith("@henkel.example>")
        assert row.sent_message_id == message["Message-ID"]
        assert message.get_content_type() == "multipart/alternative"
        assert message.get_body(preferencelist=("plain",)).get_content().strip() == row.body.strip()
        assert row.html_body is not None
        html_part = message.get_body(preferencelist=("html",))
        assert html_part is not None
        assert html_part.get_content().strip() == row.html_body.strip()
        assert "<strong>" in row.html_body
        assert "Our reference" in row.html_body
    assert received["Message-ID"] != accepted["Message-ID"]
    with factory() as session:
        reference = session.get(PORequest, request_id).reference
    assert "We have received your purchase order" in received.get_body(preferencelist=("plain",)).get_content()
    assert reference in received.get_body(preferencelist=("plain",)).get_content()
    assert (
        "Your purchase order D-2026-110 has been accepted."
        in accepted.get_body(preferencelist=("plain",)).get_content()
    )
    assert "Your order was accepted as submitted." in accepted.get_body(preferencelist=("plain",)).get_content()


def test_flagged_po_gets_a_discrepancy_email_and_a_rejection_with_the_reason(mailbox) -> None:
    inbox, factory, orders, _worker, receive, drain = mailbox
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
    rejection = inbox.sent[-1]
    assert rejection["In-Reply-To"] == "<msg1@buyer.example>"
    assert (
        "We are unable to accept your purchase order D-2026-110."
        in rejection.get_body(preferencelist=("plain",)).get_content()
    )
    assert "Reason: Products are not in our catalogue" in rejection.get_body(preferencelist=("plain",)).get_content()
    assert len(inbox.sent) == 3


def test_refused_recipient_fails_the_email_and_it_can_be_retried(mailbox) -> None:
    inbox, factory, _orders, worker, receive, drain = mailbox
    seed_sample_master_data(factory)
    inbox.fail_send = MailGatewayError("mail.recipient_refused", "The mail server refused the recipient address.")
    receive()

    received = emails_by_kind(factory)["RECEIVED"]
    assert received.status == "FAILED"
    assert received.error_message == "The mail server refused the recipient address."
    with factory() as session:
        job = session.scalar(select(ProcessingJob).where(ProcessingJob.stage == "EMAIL_RECEIVED"))
        assert job.status == "FAILED"
        assert job.last_error_code == "mail.recipient_refused"

    inbox.fail_send = None
    assert worker.service.retry_failed(job.id) is not None
    assert emails_by_kind(factory)["RECEIVED"].status == "PENDING"
    drain()
    assert emails_by_kind(factory)["RECEIVED"].status == "SENT"
    assert len(inbox.sent) == 1


def test_temporary_send_failure_keeps_the_email_pending_for_the_automatic_retry(mailbox) -> None:
    inbox, factory, _orders, _worker, receive, drain = mailbox
    seed_sample_master_data(factory)
    inbox.fail_send = MailGatewayError("mail.send_failed", "The email could not be sent.", retryable=True)
    receive()
    assert emails_by_kind(factory)["RECEIVED"].status == "PENDING"
    with factory.begin() as session:
        job = session.scalar(select(ProcessingJob).where(ProcessingJob.stage == "EMAIL_RECEIVED"))
        assert job.status == "RETRY_WAIT"
        job.next_attempt_at = utc_database_now() - timedelta(seconds=1)
    inbox.fail_send = None
    drain()
    assert emails_by_kind(factory)["RECEIVED"].status == "SENT"


def test_a_missing_sent_folder_never_fails_or_repeats_a_sent_email(mailbox) -> None:
    inbox, factory, _orders, _worker, receive, _drain = mailbox
    seed_sample_master_data(factory)
    inbox.fail_save = MailGatewayError("mail.sent_folder_missing", "No Sent folder was found on the mail server.")
    receive()
    assert emails_by_kind(factory)["RECEIVED"].status == "SENT"
    assert len(inbox.sent) == 1 and inbox.saved == []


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
            request.sender_email = "buyer@example.com"  # Still not received by email, so nothing to reply to.
            emails.queue_received(session, request)
        with factory() as session:
            assert session.scalar(select(OutboundEmail)) is None
            assert session.scalar(select(ProcessingJob)) is None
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


def test_accepted_email_lists_changes_but_not_kept_quantities_or_internal_notes() -> None:
    request = PORequest(reference="REQ-7K9M2X8P4Q6D", po_number="PO-9", email_subject="RE: Order 9")
    content = templates.accepted(
        request,
        [
            resolution("USE_OUR_PRICE", "245", "254.8"),
            resolution("APPLY_ROUNDED_QTY", "25", "24", line=3),
            resolution("MAP_PRODUCT", "DEV-20", "DEV-20L", line=4),
            resolution("REMOVE_LINE", "Developer", None, line=5),
            resolution("KEEP_AS_ORDERED", "7", "7", line=6),
            resolution("USE_OUR_UNIT", None, "Cartridge", line=7),
        ],
    )
    assert content.subject == "RE: Order 9"  # An existing reply prefix is not doubled.
    assert "- Line 1: unit price changed from ₹245.00 to ₹254.80." in content.body
    assert "- Line 3: quantity changed from 25 to 24." in content.body
    assert "- Line 4: product code changed from DEV-20 to DEV-20L." in content.body
    assert "- Line 5 (Developer): removed from the order." in content.body
    assert "- Line 7: unit set to Cartridge, as no unit was given." in content.body
    assert "Line 6" not in content.body  # A quantity kept as ordered is not a change.
    assert "Internal" not in content.body
    assert templates.accepted(PORequest(reference="REQ-1", po_number=None), []).subject == (
        "Purchase order accepted (REQ-1)"
    )


def test_money_uses_two_decimals_and_grouping() -> None:
    assert templates._money(Decimal("1234567.5")) == "₹1,234,567.50"
    assert templates._money(None) == "—"


def test_templates_escape_customer_content_and_keep_reviewer_notes_private() -> None:
    request = PORequest(
        reference="REQ-ESCAPE",
        po_number="PO-<123>",
        buyer_name='Buyer <script>alert("x")</script>',
        rejection_reason="Unavailable <img src=x onerror=alert(1)>",
    )
    for content in (templates.received(request), templates.accepted(request, []), templates.rejected(request)):
        assert "<script>" not in content.html_body
        assert "<img" not in content.html_body
        assert "&lt;script&gt;" in content.html_body
        assert "PO-&lt;123&gt;" in content.html_body
        assert "<strong>Buyer &lt;script&gt;" in content.html_body
        assert "Hello Buyer <script>" in content.body
    accepted = templates.accepted(request, [resolution("USE_OUR_PRICE", "10", "12")])
    assert "Internal:" not in accepted.html_body
    assert "Internal:" not in accepted.body


def test_accepted_template_has_clear_no_changes_and_tax_changes() -> None:
    request = PORequest(reference="REQ-1", po_number="PO-1")
    unchanged = templates.accepted(request, [])
    assert "Your order was accepted as submitted." in unchanged.html_body
    assert "Hello," in unchanged.html_body
    assert "<thead>" not in unchanged.html_body
    changed = templates.accepted(request, [resolution("USE_OUR_TAX_RATE", "12", "18")])
    assert "Tax rate" in changed.html_body
    assert "12%" in changed.html_body and "18%" in changed.html_body
    assert "tax rate changed" in changed.body
    assert "does not confirm a delivery date" in changed.body


def test_unit_conversion_is_explained_in_both_email_alternatives() -> None:
    from po_automation.features.line_checks.contracts import UnitConversion

    conversion = UnitConversion.model_construct(
        product_id=1,
        alternate_unit="CS",
        standard_unit="Bottle",
        factor=Decimal("10"),
        source_quantity=Decimal("2"),
        source_unit_price=Decimal("7000"),
        quantity=Decimal("20"),
        unit_price=Decimal("700"),
        requires_price_basis_confirmation=False,
    )
    change = resolution("CONFIRM_CONVERSION", None, None).model_copy(update={"unit_conversion": conversion})
    content = templates.accepted(PORequest(reference="REQ-1", po_number="PO-1"), [change])
    for body in (content.body, content.html_body):
        assert "2 CS" in body and "20 Bottle" in body
        assert "₹7,000.00" in body and "₹700.00" in body
    assert "Unit conversion" in content.html_body
