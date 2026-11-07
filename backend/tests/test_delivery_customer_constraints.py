"""Deterministic checks against the approved PO examples and altered suggestions."""

import json
from pathlib import Path

import pytest

from po_automation.features.delivery_plans.customer_constraints import (
    add_receiving_window_notes,
    customer_constraint_issues,
)
from po_automation.features.delivery_plans.suggestion_contracts import AIReadySuggestion, SuggestionContext

_FIXTURE = Path(__file__).resolve().parents[1] / "src/po_automation/features/demo/sample-orders.json"


def _case(number: str, *, deliveries=None) -> tuple[SuggestionContext, AIReadySuggestion]:
    fixtures = json.loads(_FIXTURE.read_text(encoding="utf-8"))
    orders = {order["id"]: order for order in fixtures["orders"]}
    original = orders[number]
    order = orders.get(original.get("base"), {}) | original
    lines = []
    for index, item in enumerate(order["lines"], start=1):
        product = fixtures["products"][item["sku"]]
        alternate = item.get("unit")
        factor = product["perShipper"] if alternate in {"CS", "BAG"} else 1
        lines.append(
            {
                "purchaseOrderItemId": index,
                "lineNumber": index,
                "productCode": item["sku"],
                "description": product["name"],
                "quantity": 50 if number == "12" else item["qty"] * factor,
                "standardUnit": product["unit"],
                "shipperSize": product["perShipper"],
                "packingPolicy": "FULL_SHIPPERS",
                "conversion": {"alternateUnit": alternate, "factor": factor} if alternate else None,
            }
        )
    context = SuggestionContext.model_validate(
        {
            "poNumber": f"DEMO-{number}",
            "currentDate": "2026-11-06",
            "shipToName": None,
            "shipToAddress": None,
            "requestedDeliveryDate": order["deliveryDate"],
            "deliveryInstructions": order["instructions"],
            "lines": lines,
        }
    )
    proposed = order["plan"]["deliveries"] if deliveries is None else deliveries
    proposal = AIReadySuggestion.model_validate(
        {
            "status": "ready",
            "splitReason": "Follow the delivery instructions." if len(proposed) > 1 else None,
            "deliveries": [
                {
                    "plannedDeliveryDate": delivery["date"],
                    "notes": delivery.get("notes"),
                    "items": [
                        {"purchaseOrderItemId": index, "quantity": quantity}
                        for index, quantity in enumerate(delivery["quantities"], start=1)
                        if quantity
                    ],
                }
                for delivery in proposed
            ],
        }
    )
    return context, proposal


@pytest.mark.parametrize("number", ["01", "02", "03", "04", "05", "06", "08", "09", "10", "12", "13", "14", "15"])
def test_approved_delivery_matches_source_constraints(number):
    assert customer_constraint_issues(*_case(number)) == []


@pytest.mark.parametrize(
    ("number", "dates", "quantities", "issue"),
    [
        ("01", ["16", "16"], [[10, 10], [10, 10]], "one shipment"),
        ("02", ["16", "20"], [[60, 20], [40, 20]], "40 Tube"),
        ("02", ["17", "20"], [[40, 20], [60, 20]], "shipment dates"),
        ("04", ["16", "20"], [[24, 24], [0, 12]], "limits each shipment to 36"),
        ("04", ["16", "20"], [[12, 24], [12, 12]], "Prioritise line 1"),
        ("04", ["16", "20"], [[24, 0], [0, 36]], "Fill the"),
        ("05", ["16", "18", "20"], [[10, 150], [0, 200], [0, 150]], "200 KG"),
        ("07", ["16", "20"], [[40, 20], [60, 20]], "Confirm the delivery dates and quantities"),
        ("10", ["16", "20"], [[0, 500], [10, 0]], "10 Bottle"),
        ("11", ["16", "20"], [[20], [20]], "15 Bottle"),
        ("12", ["16", "20"], [[20], [30]], "30 Bottle"),
        ("13", ["16", "20"], [[20, 0], [0, 20]], "10 Bottle"),
        ("14", ["16", "20"], [[50], [0]], "25 KG"),
    ],
)
def test_valid_order_totals_do_not_override_explicit_customer_requirements(number, dates, quantities, issue):
    # Ignore the empty shipment for the one-delivery BAG proposal.
    deliveries = [
        {"date": f"2026-11-{day}", "quantities": quantities}
        for day, quantities in zip(dates, quantities, strict=True)
        if any(quantities)
    ]
    assert any(issue in reason for reason in customer_constraint_issues(*_case(number, deliveries=deliveries)))


def test_unknown_unit_conversion_is_clarification():
    context, proposal = _case("14")
    changed_line = context.lines[0].model_copy(update={"conversion": None})
    context = context.model_copy(update={"lines": [changed_line]})
    assert any("quantity in bag" in issue for issue in customer_constraint_issues(context, proposal))


def test_weekday_schedule_is_checked_independently_of_the_deadline():
    context, proposal = _case("03", deliveries=[{"date": "2026-11-14", "quantities": [500, 20]}])
    assert customer_constraint_issues(context, proposal) == ["The PO requires shipments on weekdays."]


@pytest.mark.parametrize(
    ("instructions", "day", "issue"),
    [
        ("Deliver before 16 Nov 2026.", "16", "by 2026-11-15"),
        ("Deliver on or before 16 Nov 2026.", "16", None),
        ("Do not deliver before 16 Nov 2026.", "15", "on or after 2026-11-16"),
        ("Deliver between 15 Nov 2026 and 17 Nov 2026.", "16", None),
        ("Deliver between 15 Nov 2026 and 17 Nov 2026.", "18", "by 2026-11-17"),
        ("Deliver when available.", "21", "by 2026-11-20"),
    ],
)
def test_deadlines_respect_inclusive_and_exclusive_wording(instructions, day, issue):
    context, proposal = _case("02", deliveries=[{"date": f"2026-11-{day}", "quantities": [100, 40]}])
    context = context.model_copy(update={"delivery_instructions": instructions})
    issues = customer_constraint_issues(context, proposal)
    if issue:
        assert any(issue in message for message in issues)
    else:
        assert issues == []


def test_copying_an_explicit_unshippable_split_still_requires_clarification():
    context, proposal = _case(
        "11",
        deliveries=[{"date": "2026-11-16", "quantities": [15]}, {"date": "2026-11-20", "quantities": [25]}],
    )
    context = context.model_copy(
        update={"delivery_instructions": "Deliver 15 bottles on 16 Nov 2026 and 25 bottles on 20 Nov 2026."}
    )
    assert any(
        "15 Bottle" in issue and "full packs" in issue for issue in customer_constraint_issues(context, proposal)
    )


def test_incidental_pack_size_and_price_are_not_exact_allocation_amounts():
    context, proposal = _case("01")
    context = context.model_copy(
        update={
            "delivery_instructions": "Deliver the complete order on 16 Nov 2026 in cartons of 10 bottles. "
            "Line price is INR 700 per bottle. This replaces the PO issued on 12 Nov 2026."
        }
    )
    assert customer_constraint_issues(context, proposal) == []


def test_exact_quantity_for_a_unit_shared_by_several_lines_requires_a_line_reference():
    context, proposal = _case("01")
    context = context.model_copy(update={"delivery_instructions": "Deliver 20 bottles on 16 Nov 2026."})
    assert customer_constraint_issues(context, proposal) == ["Clarify the PO quantity in bottles for 2026-11-16."]


def test_source_window_is_kept_with_existing_notes_and_is_not_duplicated():
    context, proposal = _case("01", deliveries=[{"date": "2026-11-16", "quantities": [20, 20], "notes": "Use gate 2."}])
    mapped = add_receiving_window_notes(context, proposal)
    assert mapped.deliveries[0].notes == "Use gate 2.\nReceiving window 09:00 to 12:00."
    assert proposal.deliveries[0].notes == "Use gate 2."
    assert add_receiving_window_notes(context, mapped) == mapped


def test_window_applies_to_the_date_in_its_clause():
    context, proposal = _case("02")
    context = context.model_copy(update={"delivery_instructions": "Use gate 2 on 16 Nov 2026 between 09:00 and 12:00."})
    mapped = add_receiving_window_notes(context, proposal)
    assert [delivery.notes for delivery in mapped.deliveries] == ["Receiving window 09:00 to 12:00.", None]
