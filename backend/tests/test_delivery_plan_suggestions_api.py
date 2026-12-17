"""AI shipment proposals from the configured app, using an offline provider and database."""

import json
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, select
from test_delivery_plans_api import allocation, read_plan
from test_delivery_plans_api import planning_app as delivery_planning_app
from test_po_ai_pipeline import sample_po
from test_po_review_api import application as review_application
from test_po_review_api import assert_problem, create_request
from test_resolutions_api import resolved

import po_automation.app as app_module
from po_automation.features.delivery_plans.contracts import DeliveryPlanInput
from po_automation.features.processing.contracts import ProcessingFailure
from po_automation.infra.ai.client import OpenAICompatibleJsonClient
from po_automation.infra.database.models.customers import CustomerAddress
from po_automation.infra.database.models.orders import PurchaseOrder
from po_automation.infra.database.models.products import Product, ProductUnitConversion

application = review_application
planning_app = delivery_planning_app


def future_dates() -> tuple[str, str]:
    today = datetime.now(UTC).date()
    return (today + timedelta(days=10)).isoformat(), (today + timedelta(days=17)).isoformat()


def accept_with_instructions(planning_app, instructions, *, convert_case=False):
    client, factory, *_ = planning_app
    _, requested_date = future_dates()
    po = sample_po()
    po.update(requestedDeliveryDate=requested_date, deliveryInstructions=instructions)
    po["items"][0].update(quantity="56", lineAmount="13720.00")
    po["items"][1].update(quantity="24", uom="L", lineAmount="7200.00")
    if convert_case:
        with factory.begin() as session:
            product = session.scalar(select(Product).where(Product.sku == "HC-1N"))
            session.add(ProductUnitConversion(product_id=product.id, alternate_unit="Case", unit_key="case", factor=8))
        po["items"][0].update(quantity="7", unitPrice="1960", uom="Case")
    request_id, _ = create_request(planning_app, data=po)
    if convert_case:
        details = client.get(f"/api/v1/requests/{request_id}").json()
        resolved(
            client,
            request_id,
            1,
            issue="UNIT_MISMATCH",
            action="CONFIRM_CONVERSION",
            conversion=details["lineChecks"][0]["unitConversion"],
        )
    accepted = client.post(f"/api/v1/requests/{request_id}/accept")
    assert accepted.status_code == 200, accepted.text
    return f"/api/v1/purchase-orders/{accepted.json()['purchaseOrderId']}/delivery-plan"


def proposal(lines, *, multiple=False):
    first_date, last_date = future_dates()
    if multiple:
        first, second = lines
        return {
            "status": "ready",
            "splitReason": "The buyer booked two receiving slots.",
            "deliveries": [
                {"plannedDeliveryDate": first_date, "items": [allocation(first, "32"), allocation(second, "12")]},
                {"plannedDeliveryDate": last_date, "items": [allocation(first, "24"), allocation(second, "12")]},
            ],
        }
    return {
        "status": "ready",
        "deliveries": [
            {"plannedDeliveryDate": last_date, "items": [allocation(line, line["quantity"]) for line in lines]}
        ],
    }


def prompt_context(ai):
    _, user = ai.calls[-1]
    return json.loads(user[user.index("{") :])


@pytest.mark.parametrize("multiple", [False, True], ids=["single", "multiple"])
def test_suggests_from_accepted_order_without_writing(planning_app, multiple):
    client, factory, _, ai = planning_app
    first_date, last_date = future_dates()
    instructions = (
        f"Deliver 32 pieces and 12 L on {first_date}, and the balance on {last_date}."
        if multiple
        else f"Deliver both lines together on {last_date} between 09:00 and 12:00."
    )
    url = accept_with_instructions(planning_app, instructions)
    before = read_plan(client, url)
    if multiple:
        existing = client.put(url, json={"deliveries": [{"notes": "Saved manual draft", "items": []}]})
        assert existing.status_code == 200, existing.text
        before = existing.json()
    result = proposal(before["lines"], multiple=multiple)
    result["deliveries"][0]["notes"] = "Receiving gate 2"
    ai.responses.append(result)

    writes = []

    def collect_writes(_conn, _cursor, statement, _parameters, _context, _executemany):
        if statement.split()[0].upper() in {"INSERT", "UPDATE", "DELETE"}:
            writes.append(statement)

    engine = factory.kw["bind"]
    event.listen(engine, "before_cursor_execute", collect_writes)
    try:
        response = client.post(f"{url}/suggestion")
    finally:
        event.remove(engine, "before_cursor_execute", collect_writes)

    assert response.status_code == 200, response.text
    actual = response.json()
    assert actual["status"] == "ready"
    assert actual["orderId"] == before["orderId"]
    assert actual["baseRevision"] == (before["plan"]["revision"] if multiple else None)
    assert actual["splitReason"] == result.get("splitReason")
    assert len(actual["deliveries"]) == len(result["deliveries"])
    for delivery, expected in zip(actual["deliveries"], result["deliveries"], strict=True):
        assert delivery["plannedDeliveryDate"] == expected["plannedDeliveryDate"]
        assert delivery["notes"] == (
            expected.get("notes") if multiple else "Receiving gate 2\nReceiving window 09:00 to 12:00."
        )
        assert {item["purchaseOrderItemId"]: Decimal(item["quantity"]) for item in delivery["items"]} == {
            item["purchaseOrderItemId"]: Decimal(item["quantity"]) for item in expected["items"]
        }
    assert writes == []
    assert read_plan(client, url) == before
    context = prompt_context(ai)
    assert (context["poNumber"], context["shipToAddress"], context["requestedDeliveryDate"]) == (
        before["poNumber"],
        "Peenya",
        last_date,
    )
    assert context["deliveryInstructions"] == instructions
    assert [line["purchaseOrderItemId"] for line in context["lines"]] == [line["id"] for line in before["lines"]]


def test_uses_confirmed_conversion_and_accepted_snapshots_instead_of_current_master(planning_app):
    client, factory, _, ai = planning_app
    _, last_date = future_dates()
    instructions = f"Deliver all seven cases of line 1 and all 24 L of line 2 on {last_date}."
    url = accept_with_instructions(planning_app, instructions, convert_case=True)
    before = read_plan(client, url)
    with factory.begin() as session:
        product = session.get(Product, before["lines"][0]["productId"])
        product.shipper_size = 16
        conversion = session.scalar(select(ProductUnitConversion).where(ProductUnitConversion.product_id == product.id))
        conversion.factor = 4
        order = session.get(PurchaseOrder, before["orderId"])
        address = session.get(CustomerAddress, order.ship_to_address_id)
        address.address = "New warehouse address"
    proposed = proposal(before["lines"])
    proposed["deliveries"][0]["items"][0]["quantity"] = "56.00000"
    proposed["deliveries"][0]["items"][1]["quantity"] = "2.4e1"
    ai.responses.append(proposed)

    response = client.post(f"{url}/suggestion")
    assert response.status_code == 200, response.text
    delivery = response.json()["deliveries"][0]
    assert [item["quantity"] for item in delivery["items"]] == ["56", "24"]
    assert not {"carrier", "route", "estimatedCost"} & delivery.keys()
    context = prompt_context(ai)
    assert context["shipToAddress"] == "Peenya"
    assert context["deliveryInstructions"] == instructions
    first, second = context["lines"]
    assert (Decimal(first["quantity"]), first["standardUnit"], first["shipperSize"], first["packingPolicy"]) == (
        56,
        "pieces",
        8,
        "FULL_SHIPPERS",
    )
    assert first["conversion"]["alternateUnit"] == "Case"
    assert Decimal(first["conversion"]["factor"]) == 8
    assert second["conversion"] is None
    payload = ai.calls[-1][1].lower()
    assert all(field not in payload for field in ("unitprice", "total", "paymentterms", "pdf", "secret", "13720"))
    assert read_plan(client, url) == before


def test_returns_clarification_without_creating_plan(planning_app):
    client, _, _, ai = planning_app
    url = accept_with_instructions(planning_app, "Ship in two deliveries. Call us to confirm the split and dates.")
    before = read_plan(client, url)
    issues = [{"question": "Confirm the expected dates and quantities for both deliveries.", "options": []}]
    ai.responses.append({"status": "needs_clarification", "issues": issues})
    response = client.post(f"{url}/suggestion")
    assert response.status_code == 200, response.text
    assert response.json() == {
        "status": "needs_clarification",
        "orderId": before["orderId"],
        "baseRevision": None,
        "issues": issues,
    }
    assert read_plan(client, url) == before


def test_clarification_names_lines_by_number_without_internal_ids(planning_app):
    client, _, _, ai = planning_app
    url = accept_with_instructions(planning_app, "Ship in two deliveries. Call us to confirm the split and dates.")
    ai.responses.append(
        {
            "status": "needs_clarification",
            "issues": [
                {
                    "question": "For line 2 (purchaseOrderItemId 43), which date should receive this line?",
                    "options": ["Ship it on the first date", "Ship it on the last date"],
                }
            ],
        }
    )
    response = client.post(f"{url}/suggestion")
    assert response.status_code == 200, response.text
    assert response.json()["issues"] == [
        {
            "question": "For line 2, which date should receive this line?",
            "options": ["Ship it on the first date", "Ship it on the last date"],
        }
    ]


def test_reviewer_answers_reach_the_provider_as_decisions(planning_app):
    client, _, _, ai = planning_app
    url = accept_with_instructions(planning_app, "Deliver both lines together on the requested date.")
    before = read_plan(client, url)
    ai.responses.append(proposal(before["lines"]))
    answers = [{"question": "Which date should receive line 2?", "answer": "The first date."}]
    response = client.post(f"{url}/suggestion", json={"answers": answers})
    assert response.status_code == 200, response.text
    assert prompt_context(ai)["reviewerAnswers"] == answers
    ai.responses.append(proposal(before["lines"]))
    assert client.post(f"{url}/suggestion").status_code == 200
    assert prompt_context(ai)["reviewerAnswers"] == []


@pytest.mark.parametrize("first_quantity", [16, 15], ids=["wrong_allocation", "packing_conflict"])
def test_ready_suggestion_with_conflicting_explicit_split_returns_clarification(planning_app, first_quantity):
    client, _, _, ai = planning_app
    first_date, last_date = future_dates()
    url = accept_with_instructions(
        planning_app, f"Deliver {first_quantity} pieces on {first_date}, and the balance on {last_date}."
    )
    before = read_plan(client, url)
    suggested = proposal(before["lines"], multiple=True)
    if first_quantity == 15:
        # The provider copied the customer's requested split, which cannot use full packs.
        suggested["deliveries"][0]["items"][0]["quantity"] = "15"
        suggested["deliveries"][1]["items"][0]["quantity"] = "41"
    # The default 32 + 24 split uses full packs but overrides the requested first allocation.
    ai.responses.append(suggested)

    response = client.post(f"{url}/suggestion")
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "needs_clarification"
    assert f"{first_quantity} pieces" in response.json()["issues"][0]["question"]
    assert response.json()["issues"][0]["options"] == []
    assert "deliveries" not in response.json()
    assert read_plan(client, url) == before


def test_rejects_confirmed_plan_before_calling_provider(planning_app):
    client, _, _, ai = planning_app
    url = accept_with_instructions(planning_app, "Deliver both lines together on the requested date.")
    before = read_plan(client, url)
    body = {"deliveries": proposal(before["lines"])["deliveries"]}
    confirmed = client.post(f"{url}/confirm", json=body)
    assert confirmed.status_code == 200, confirmed.text
    calls_before = len(ai.calls)
    assert_problem(client.post(f"{url}/suggestion"), "delivery_plans.already_confirmed", 409)
    assert len(ai.calls) == calls_before
    assert read_plan(client, url) == confirmed.json()


@pytest.mark.parametrize(
    ("failure", "status", "code", "retryable"),
    [
        ("timeout", 504, "delivery_plans.suggestion_failed", True),
        ("rate_limit", 503, "delivery_plans.suggestion_failed", True),
        ("rejected", 502, "delivery_plans.suggestion_failed", False),
        ("invalid_json", 502, "delivery_plans.invalid_suggestion", False),
        ("malformed", 502, "delivery_plans.invalid_suggestion", False),
        ("wrong_line", 502, "delivery_plans.invalid_suggestion", False),
        ("partial_pack", 502, "delivery_plans.invalid_suggestion", False),
        ("past_date", 502, "delivery_plans.invalid_suggestion", False),
    ],
)
def test_provider_failures_preserve_existing_draft(planning_app, failure, status, code, retryable):
    client, _, _, ai = planning_app
    url = accept_with_instructions(planning_app, "Deliver both lines together on the requested date.")
    saved = client.put(url, json={"deliveries": [{"notes": "Keep this draft", "items": []}]})
    assert saved.status_code == 200, saved.text
    before = saved.json()
    answer = proposal(before["lines"], multiple=(failure == "partial_pack"))
    upstream_detail = "Private upstream content"
    if failure == "timeout":
        answer = ProcessingFailure("ai.timeout", upstream_detail, retryable=True)
    elif failure == "rate_limit":
        answer = ProcessingFailure("ai.http_error", upstream_detail, retryable=True, http_status=429)
    elif failure == "rejected":
        answer = ProcessingFailure("ai.http_error", upstream_detail, retryable=False, http_status=401)
    elif failure == "invalid_json":
        answer = ProcessingFailure("ai.invalid_json", upstream_detail, retryable=True)
    elif failure == "malformed":
        answer["unknownField"] = upstream_detail
    elif failure == "wrong_line":
        answer["deliveries"][0]["items"][0]["purchaseOrderItemId"] = 999999
    elif failure == "past_date":
        answer["deliveries"][0]["plannedDeliveryDate"] = "2000-01-01"
    else:
        answer["deliveries"][0]["items"][0]["quantity"] = "31"
        answer["deliveries"][1]["items"][0]["quantity"] = "25"
    ai.responses.append(answer)

    calls_before = len(ai.calls)
    response = client.post(f"{url}/suggestion")
    assert_problem(response, code, status)
    assert response.json()["data"]["retryable"] is retryable
    assert upstream_detail not in response.text
    assert len(ai.calls) == calls_before + 1
    assert read_plan(client, url) == before
    if retryable:
        ai.responses.append(proposal(before["lines"]))
        retry = client.post(f"{url}/suggestion")
        assert retry.status_code == 200, retry.text
        assert read_plan(client, url) == before


def test_returns_unavailable_when_configured_ai_is_disabled(planning_app):
    client, _, app, ai = planning_app
    url = accept_with_instructions(planning_app, "Deliver both lines together.")
    before = read_plan(client, url)
    calls_before = len(ai.calls)
    disabled_app = app_module.create_app(app.state.settings.model_copy(update={"ai_enabled": False}))
    with TestClient(disabled_app) as disabled_client:
        response = disabled_client.post(f"{url}/suggestion")
        assert_problem(response, "delivery_plans.suggestion_unavailable", 503)
        assert read_plan(disabled_client, url) == before
    assert len(ai.calls) == calls_before


def test_rejects_proposal_when_saved_revision_changes_during_generation(planning_app, monkeypatch):
    client, _, app, ai = planning_app
    url = accept_with_instructions(planning_app, "Deliver both lines together on the requested date.")
    saved = client.put(url, json={"deliveries": [{"notes": "Original revision", "items": []}]})
    assert saved.status_code == 200, saved.text
    before = saved.json()
    ai.responses.append(proposal(before["lines"]))
    generate_json = ai.generate_json
    concurrent_saves = []

    def update_saved_plan(system, user):
        changed = DeliveryPlanInput.model_validate(
            {"revision": before["plan"]["revision"], "deliveries": [{"notes": "Concurrent edit", "items": []}]}
        )
        saved_plan = app.state.delivery_plan_service.save_draft(before["orderId"], changed)
        concurrent_saves.append(saved_plan.model_dump(mode="json"))
        return generate_json(system, user)

    monkeypatch.setattr(ai, "generate_json", update_saved_plan)
    response = client.post(f"{url}/suggestion")
    assert_problem(response, "delivery_plans.stale_revision", 409)
    assert response.json()["data"]["currentRevision"] == 2
    assert len(concurrent_saves) == 1
    assert read_plan(client, url) == concurrent_saves[0]


def test_uses_configured_ai_http_endpoint_and_timeout(planning_app, monkeypatch):
    client, _, app, _ = planning_app
    url = accept_with_instructions(planning_app, "Deliver the complete order together on the requested date.")
    before = read_plan(client, url)
    expected = proposal(before["lines"])
    calls = []

    def upstream(request):
        calls.append(request)
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(expected)}}]})

    with httpx.Client(transport=httpx.MockTransport(upstream)) as http:
        monkeypatch.setattr(
            app_module,
            "OpenAICompatibleJsonClient",
            lambda **settings: OpenAICompatibleJsonClient(**settings, http_client=http),
        )
        settings = app.state.settings.model_copy(
            update={"ai_base_url": "https://planning.example/v1", "ai_model": "gpt-6.1-terra", "ai_timeout_seconds": 7.0}
        )
        with TestClient(app_module.create_app(settings)) as planner:
            response = planner.post(f"{url}/suggestion")
            assert response.status_code == 200, response.text
            assert response.json()["status"] == "ready"
            assert read_plan(planner, url) == before

    (request,) = calls
    assert (request.method, str(request.url)) == ("POST", "https://planning.example/v1/chat/completions")
    assert request.headers["Authorization"] == "Bearer secret"
    assert request.extensions["timeout"]["read"] == 7.0
    payload = json.loads(request.content)
    assert payload["model"] == "gpt-6.1-terra"
    assert payload["response_format"] == {"type": "json_object"}
    assert [message["role"] for message in payload["messages"]] == ["system", "user"]
