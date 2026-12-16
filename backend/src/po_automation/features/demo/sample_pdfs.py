"""One source of sample PO values, resolved against the download's business date."""

import json
import re
from datetime import date, datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal
from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZipFile

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import Flowable, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

SOURCE = Path(__file__).with_name("sample-orders.json")
INDIA_TIME = timezone(timedelta(hours=5, minutes=30))


def business_today() -> date:
    return datetime.now(INDIA_TIME).date()


def resolve_samples(reference: date) -> dict:
    data = json.loads(SOURCE.read_text(encoding="utf-8"))
    anchor = date.fromisoformat(data["poDate"])
    offset = reference - anchor
    original_dates = sorted({date.fromisoformat(value) for value in re.findall(r"\d{4}-\d{2}-\d{2}", json.dumps(data))})
    resolved_dates = {anchor: reference}
    previous = reference
    for original in original_dates:
        if original <= anchor:
            continue
        candidate = max(original + offset, previous + timedelta(days=1))
        while candidate.weekday() >= 5:
            candidate += timedelta(days=1)
        resolved_dates[original] = candidate
        previous = candidate

    def resolved(original):
        return resolved_dates.get(original, original + offset)

    def shift(value):
        if isinstance(value, dict):
            return {key: shift(item) for key, item in value.items()}
        if isinstance(value, list):
            return [shift(item) for item in value]
        if isinstance(value, str):
            value = re.sub(r"\b\d{4}-\d{2}-\d{2}\b", lambda m: resolved(date.fromisoformat(m[0])).isoformat(), value)

            def display(match):
                day = resolved(datetime.strptime(match[0], "%d %b %Y").date())
                return f"{day.day} {day:%b %Y}"

            value = re.sub(r"\b\d{1,2} [A-Z][a-z]{2} \d{4}\b", display, value)
            return re.sub(r"\bPO-(\d{3})\b", lambda m: f"PO-{reference:%Y%m%d}-{m[1]}", value)
        return value

    return shift(data)


def purchase_orders(reference: date) -> tuple[dict, list[dict]]:
    data = resolve_samples(reference)
    return data, data["orders"]


def accepted_lines(order: dict) -> list[tuple[int, dict]]:
    """The PO's own line numbers and accepted values of the lines kept after review."""
    return [(number, row["accepted"]) for number, row in enumerate(order["lines"], 1) if row["accepted"]]


def file_name(data: dict, order: dict) -> str:
    name = re.sub(r"[^A-Za-z0-9]+", "_", data["buyers"][order["buyer"]]["name"]).strip("_")
    return f"PO-{order['id']}_{name}.pdf"


def render_po(data: dict, order: dict, reference: date) -> bytes:
    output = BytesIO()
    doc = SimpleDocTemplate(output, pagesize=A4, leftMargin=36, rightMargin=36, topMargin=32, bottomMargin=32)
    width = A4[0] - 72
    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle(name="POText", fontName="Helvetica", fontSize=8, leading=11, spaceAfter=3))
    styles.add(
        ParagraphStyle(name="POLabel", parent=styles["POText"], textColor=colors.HexColor("#54657a"), fontSize=7)
    )
    styles.add(ParagraphStyle(name="PORight", parent=styles["POText"], alignment=TA_RIGHT))
    # Left-aligned, so the title lines up with the PO number on its right and the blocks below it.
    styles.add(ParagraphStyle(name="POTitle", parent=styles["Title"], alignment=TA_LEFT, spaceAfter=4))

    def p(text, style="POText"):
        text = str(text).replace("₹", "INR ").replace("–", "-").replace("—", "-")
        return Paragraph(escape(text).replace("\n", "<br/>"), styles[style])

    def money(value):
        return f"{Decimal(value):,.2f}"

    def block(label, name, address, gst=None):
        rows = [p(label, "POLabel"), p(name), p(address)]
        if gst:
            rows.append(p(f"GSTIN {gst}"))
        return rows

    buyer = data["buyers"][order["buyer"]]
    supplier = data["supplier"]
    destination = order.get("shipTo", {"name": buyer["shipTo"], "address": buyer["address"]})
    omit = set(order.get("omit", []))
    number = "" if "poNumber" in omit else f"PO-{reference:%Y%m%d}-{int(order['id']):03d}"
    heading = Table(
        [[Paragraph("Purchase Order", styles["POTitle"]), p(number, "PORight")]], colWidths=[width * 0.6, width * 0.4]
    )
    heading.setStyle(
        TableStyle(
            [("LINEBELOW", (0, 0), (-1, -1), 1.5, colors.HexColor("#1e3a5f")), ("VALIGN", (0, 0), (-1, -1), "BOTTOM")]
        )
    )
    story: list[Flowable] = [heading, Spacer(1, 8)]
    meta = Table(
        [
            [
                block("PO DATE", reference.strftime("%d %b %Y"), ""),
                block("DELIVERY DATE", date.fromisoformat(order["deliveryDate"]).strftime("%d %b %Y"), ""),
                block("CURRENCY", "INR", ""),
            ]
        ],
        colWidths=[width / 3] * 3,
    )
    story += [meta, Spacer(1, 6)]
    parties = Table(
        [
            [
                # A PO may print its own (for example mistyped) GSTIN.
                block("CUSTOMER", buyer["name"], buyer["address"], order.get("gstin", buyer["gstin"])),
                block(
                    "SUPPLIER",
                    "" if "supplierName" in omit else supplier["name"],
                    supplier["address"],
                    supplier["gstin"],
                ),
            ],
            [
                block("BILL TO", buyer["name"], buyer["address"]),
                block("SHIP TO", destination["name"], destination["address"]),
            ],
        ],
        colWidths=[width / 2] * 2,
    )
    parties.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
                ("LINEBELOW", (0, 0), (-1, -1), 0.4, colors.HexColor("#d1d5db")),
            ]
        )
    )
    story += [parties, Spacer(1, 10), p("ORDER ITEMS", "POLabel")]
    rows = [
        [
            p(text, "POLabel")
            for text in ["No.", "Product / Details", "Quantity", "Unit price (INR)", "Tax", "Amount (INR)"]
        ]
    ]
    amounts = []
    taxes = []
    for index, item in enumerate(order["lines"]):
        # A line prints what the customer wrote: its own description, code, unit, price and GST, any of them blank.
        product = data["products"].get(item["sku"] or "", {})
        price = None if item["pricePaise"] is None else Decimal(item["pricePaise"]) / 100
        amount = None if price is None else (price * item["qty"]).quantize(Decimal(".01"), ROUND_HALF_UP)
        amounts.append(amount)
        # Each line carries its own GST rate; the order total adds up the tax of every line.
        printed_rate = item.get("taxRate", data["taxRate"])
        rate = None if printed_rate is None else Decimal(str(printed_rate))
        taxes.append(
            None if amount is None or rate is None else (amount * rate / 100).quantize(Decimal(".01"), ROUND_HALF_UP)
        )
        details = item.get("name", product.get("name", "")) + "\n" + item.get("size", product.get("size", ""))
        code = item.get("code", item["sku"])
        if code:
            details += "\nProduct code " + code
        unit = item.get("unit", product.get("unit", ""))
        rows.append(
            [
                p(index + 1),
                p(details),
                p(f"{item['qty']}\n{unit}", "PORight"),
                p("" if price is None else money(price), "PORight"),
                p("" if printed_rate is None else f"{printed_rate}%", "PORight"),
                p("" if amount is None else money(amount), "PORight"),
            ]
        )
    items = Table(rows, colWidths=[25, width - 281, 58, 75, 35, 88], repeatRows=1)
    items.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eef2f7")),
                ("LINEBELOW", (0, 0), (-1, -1), 0.4, colors.HexColor("#d1d5db")),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    story += [items, Spacer(1, 10)]
    subtotal = None if None in amounts else sum((amount for amount in amounts if amount is not None), Decimal(0))
    tax = None if None in taxes else sum((value for value in taxes if value is not None), Decimal(0))
    totals = Table(
        [
            [p(label), p("" if value is None else money(value), "PORight")]
            for label, value in [
                ("Subtotal", subtotal),
                ("Tax amount", tax),
                ("Grand total", None if subtotal is None or tax is None else subtotal + tax),
            ]
        ],
        colWidths=[110, 100],
    )
    summary = Table([[block("PAYMENT TERMS", data["paymentTerms"], ""), totals]], colWidths=[width - 210, 210])
    instructions = Table(
        [[block("DELIVERY INSTRUCTIONS", order["instructions"], ""), block("NOTES", data["notes"], "")]],
        colWidths=[width * 0.6, width * 0.4],
    )
    instructions.setStyle(
        TableStyle(
            [("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEABOVE", (0, 0), (-1, 0), 0.4, colors.HexColor("#d1d5db"))]
        )
    )
    story += [
        KeepTogether(
            [summary, Spacer(1, 8), instructions, Spacer(1, 20), p("Authorised Signatory\n" + buyer["name"], "PORight")]
        )
    ]
    doc.build(story)
    return output.getvalue()


def _guide_entry(data: dict, order: dict) -> list[str]:
    steps = []
    for number, row in enumerate(order["lines"], 1):
        for step in row["resolve"]:
            action = step["action"].replace("_", " ").capitalize()
            target = f" {step['mapTo']}" if step.get("mapTo") else ""
            if step.get("targetUnit"):
                target = f" {step['targetQuantity']} {step['targetUnit']}"
            steps.append(f"- Line {number}: {step['issue']} -> {action}{target}")
    entry = [f"## PO {order['id']} - {order['scenario']}", order["review"], ""]
    if steps:
        entry += [*steps, ""]
    entry += ["After resolving the checks, review the recalculated totals and accept the order."]
    return [*entry, ""]


def generate_archive(reference: date) -> bytes:
    data, orders = purchase_orders(reference)
    output = BytesIO()
    guide = [
        "# Purchase order review guide",
        f"Reference date: {reference.isoformat()}",
        "",
        "GST numbers and business records in this sample set are illustrative and are not verified registrations.",
        "Reset Demo Data removes all customers, so the first PO from each customer asks to create it.",
        "Process PO 01 first: create or link the customer and its address, then accept the clean order.",
        "PO 02 uses the same customer and address, so the walkthrough can focus on line review.",
        "Quantity reductions and removal of unsupported products are demo decisions; confirm them with the buyer in real use.",
        "Prices, GST rates, and discount rules are illustrative POC data. Prices are INR per printed unit before tax.",
        "Conversions are product-specific. In the public review sample, one box contains 10 notebooks.",
        "",
        "## Totals to verify",
        "| Order | Printed subtotal | Printed tax | Printed total | Total after the documented review |",
        "|---|---:|---:|---:|---:|",
    ]
    for order in orders:
        amounts = [
            None if row["pricePaise"] is None else Decimal(row["pricePaise"]) * row["qty"] / 100
            for row in order["lines"]
        ]
        rates = [row.get("taxRate", data["taxRate"]) for row in order["lines"]]
        subtotal = None if None in amounts else sum(amounts, Decimal(0))
        tax = (
            None
            if None in amounts or None in rates
            else sum(
                (amount * Decimal(str(rate)) / 100).quantize(Decimal(".01"), ROUND_HALF_UP)
                for amount, rate in zip(amounts, rates, strict=True)
            )
        )
        total = None if subtotal is None or tax is None else subtotal + tax

        def display(value):
            return "Not printed" if value is None else f"{Decimal(str(value)):,.2f}"

        reviewed = order.get("reviewedTotals", {}).get("total")
        guide.append(
            f"| PO {order['id']} | {display(subtotal)} | {display(tax)} | {display(total)} | "
            f"{display(reviewed) if reviewed is not None else 'See review steps'} |"
        )
    guide += ["", "## Customer reference data", "| Customer | GSTIN | Default delivery address |", "|---|---|---|"]
    for buyer in data["buyers"].values():
        address = buyer["address"].replace("\n", ", ")
        guide.append(f"| {buyer['name']} | {buyer['gstin']} | {address} |")
    guide.append("")
    with ZipFile(output, "w", ZIP_DEFLATED) as archive:
        for order in orders:
            archive.writestr(file_name(data, order), render_po(data, order, reference))
            guide += _guide_entry(data, order)
        archive.writestr("purchase-orders.md", "\n".join(guide))
    return output.getvalue()
