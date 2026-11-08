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
    order = next(order for order in fixtures["orders"] if order["id"] == number)
    lines = []
    # Planning sees the accepted order: removed lines are gone, quantities are in our units.
    for index, (line_number, row) in enumerate(
        ((number, row) for number, row in enumerate(order["lines"], 1) if row["accepted"]), start=1
    ):
        accepted = row["accepted"]
        product = fixtures["products"][accepted["sku"]]
        printed = row.get("unit", product["unit"])
        converted = printed and printed != product["unit"]
        lines.append(
            {
                "purchaseOrderItemId": index,
                "lineNumber": line_number,
                "productCode": accepted["sku"],
                "description": product["name"],
                "quantity": accepted["qty"],
                "standardUnit": product["unit"],
                "shipperSize": product["perShipper"],
                "packingPolicy": "FULL_SHIPPERS",
                "conversion": {"alternateUnit": printed, "factor": accepted["qty"] // row["qty"]}
                if converted
                else None,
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


@pytest.mark.parametrize("number", ["01", "02", "03", "04", "05"])
def test_approved_delivery_matches_source_constraints(number):
    assert customer_constraint_issues(*_case(number)) == []


@pytest.mark.parametrize(
    ("number", "dates", "quantities", "issue"),
    [
        ("01", ["17", "18"], [[20, 20, 30, 100, 40], [20, 0, 0, 0, 0]], "one shipment"),
        ("02", ["17", "24"], [[40, 20, 0, 24, 0], [20, 0, 120, 24, 24]], "30 Bottle of line 1"),
        ("02", ["18", "24"], [[30, 20, 0, 24, 0], [30, 0, 120, 24, 24]], "shipment dates"),
        ("03", ["18"], [[50, 200, 50, 20, 36, 36]], "shipment dates"),
        ("03", ["18", "25"], [[25, 100, 30, 20, 24, 24], [25, 100, 20, 0, 12, 12]], "full packs for line 1"),
        ("05", ["19", "20"], [[30, 20, 0, 0], [0, 0, 40, 15]], "one shipment"),
        ("04", ["16", "23", "30"], [[150, 24, 12, 200, 10], [200, 24, 12, 160, 10], [150, 24, 12, 140, 10]], "200 KG"),
        ("04", ["16", "23"], [[350, 48, 24, 360, 20], [150, 24, 12, 140, 10]], "three shipments"),
    ],
)
def test_valid_order_totals_do_not_override_explicit_customer_requirements(number, dates, quantities, issue):
    deliveries = [
        {"date": f"2026-11-{day}", "quantities": quantities}
        for day, quantities in zip(dates, quantities, strict=True)
        if any(quantities)
    ]
    assert any(issue in reason for reason in customer_constraint_issues(*_case(number, deliveries=deliveries)))


def test_unknown_unit_conversion_is_clarification():
    context, proposal = _case("03")
    changed_line = context.lines[0].model_copy(update={"conversion": None})
    context = context.model_copy(
        update={
            "lines": [changed_line, *context.lines[1:]],
            "delivery_instructions": "On 18 Nov 2026 deliver 3 cases of line 1.",
        }
    )
    assert any("quantity in cases" in issue for issue in customer_constraint_issues(context, proposal))


def test_weekday_schedule_is_checked_independently_of_the_deadline():
    context, proposal = _case("05", deliveries=[{"date": "2026-11-14", "quantities": [30, 20, 40, 15]}])
    context = context.model_copy(
        update={"delivery_instructions": "Deliver the complete order on weekdays only, by 20 Nov 2026."}
    )
    assert customer_constraint_issues(context, proposal) == ["The PO requires shipments on weekdays."]


@pytest.mark.parametrize(
    ("instructions", "day", "issue"),
    [
        ("Deliver before 16 Nov 2026.", "16", "by 2026-11-15"),
        ("Deliver on or before 16 Nov 2026.", "16", None),
        ("Do not deliver before 16 Nov 2026.", "15", "on or after 2026-11-16"),
        ("Deliver between 15 Nov 2026 and 17 Nov 2026.", "16", None),
        ("Deliver between 15 Nov 2026 and 17 Nov 2026.", "18", "by 2026-11-17"),
        ("Deliver when available.", "25", "by 2026-11-24"),
    ],
)
def test_deadlines_respect_inclusive_and_exclusive_wording(instructions, day, issue):
    context, proposal = _case("02", deliveries=[{"date": f"2026-11-{day}", "quantities": [60, 20, 120, 48, 24]}])
    context = context.model_copy(update={"delivery_instructions": instructions})
    issues = customer_constraint_issues(context, proposal)
    if issue:
        assert any(issue in message for message in issues)
    else:
        assert issues == []


def test_copying_an_explicit_unshippable_split_still_requires_clarification():
    context, proposal = _case(
        "01",
        deliveries=[
            {"date": "2026-11-16", "quantities": [15, 20, 30, 100, 40]},
            {"date": "2026-11-20", "quantities": [25, 0, 0, 0, 0]},
        ],
    )
    context = context.model_copy(
        update={
            "delivery_instructions": "Deliver 15 bottles of line 1 on 16 Nov 2026 and 25 bottles of line 1 "
            "on 20 Nov 2026."
        }
    )
    assert any(
        "15 Bottle" in issue and "full packs" in issue for issue in customer_constraint_issues(context, proposal)
    )


def test_incidental_pack_size_and_price_are_not_exact_allocation_amounts():
    context, proposal = _case("01")
    context = context.model_copy(
        update={
            "delivery_instructions": "Deliver the complete order on 17 Nov 2026 in cartons of 10 bottles. "
            "Line price is INR 700 per bottle. This replaces the PO issued on 12 Nov 2026."
        }
    )
    assert customer_constraint_issues(context, proposal) == []


def test_exact_quantity_for_a_unit_shared_by_several_lines_requires_a_line_reference():
    context, proposal = _case("01")
    context = context.model_copy(update={"delivery_instructions": "Deliver 20 bottles on 17 Nov 2026."})
    assert customer_constraint_issues(context, proposal) == ["Clarify the PO quantity in bottles for 2026-11-17."]


def test_source_window_is_kept_with_existing_notes_and_is_not_duplicated():
    context, proposal = _case(
        "01", deliveries=[{"date": "2026-11-17", "quantities": [40, 20, 30, 100, 40], "notes": "Use gate 2."}]
    )
    mapped = add_receiving_window_notes(context, proposal)
    assert mapped.deliveries[0].notes == "Use gate 2.\nReceiving window 09:00 to 12:00."
    assert proposal.deliveries[0].notes == "Use gate 2."
    assert add_receiving_window_notes(context, mapped) == mapped


def test_window_applies_to_the_date_in_its_clause():
    context, proposal = _case("02")
    context = context.model_copy(update={"delivery_instructions": "Use gate 2 on 17 Nov 2026 between 09:00 and 12:00."})
    mapped = add_receiving_window_notes(context, proposal)
    assert [delivery.notes for delivery in mapped.deliveries] == ["Receiving window 09:00 to 12:00.", None]


def test_a_line_kept_as_ordered_is_not_held_to_the_po_full_carton_wording():
    context, proposal = _case("03")
    first = proposal.deliveries[0].items[0]
    odd = proposal.model_copy(
        update={
            "deliveries": [
                proposal.deliveries[0].model_copy(
                    update={"items": [first.model_copy(update={"quantity": first.quantity + 1})]}
                )
            ]
        }
    )
    line = next(line for line in context.lines if line.purchase_order_item_id == first.purchase_order_item_id)
    flagged = f"The PO requires full packs for line {line.line_number}."
    assert flagged in customer_constraint_issues(context, odd)
    kept = [
        item.model_copy(update={"packing_policy": "PARTIAL_ALLOWED"}) if item is line else item
        for item in context.lines
    ]
    assert flagged not in customer_constraint_issues(context.model_copy(update={"lines": kept}), odd)
