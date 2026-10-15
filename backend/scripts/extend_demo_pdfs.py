"""Build the 30-order sample download with repeat orders for existing customers.

Run from the repository root with reportlab and pypdf installed:
    uv run --with reportlab --with pypdf python backend/scripts/extend_demo_pdfs.py
The generated PDFs also remain in output/pdf for visual review.
"""

import re
from datetime import date, datetime, timedelta
from decimal import Decimal
from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from pypdf import PdfReader
from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas
from reportlab.platypus import Paragraph, Table, TableStyle

ROOT = Path(__file__).resolve().parents[2]
ARCHIVE = ROOT / "frontend/public/demo/henkel-demo-purchase-orders.zip"
OUTPUT = ROOT / "output/pdf"
INK = colors.HexColor("#1c354d")
MUTED = colors.HexColor("#64748b")
LINE = colors.HexColor("#ccd8e2")
PALE = colors.HexColor("#ecf2f6")

# Product descriptions, demonstration codes and prices follow the existing set.
PRODUCTS = [
    ("LOCTITE 243 - medium-strength threadlocker", "DEMO-L243-050", "35061000", "50 ml", "Bottle", 850),
    (
        "LOCTITE 638 - retaining compound for cylindrical metal parts",
        "DEMO-L638-050",
        "35061000",
        "50 ml",
        "Bottle",
        950,
    ),
    (
        "BONDERITE C-NE 750 - neutral industrial cleaner for metal components",
        "DEMO-BC750-20KG",
        "34029099",
        "20 kg can",
        "Kg",
        220,
    ),
    ("LOCTITE 518 - gasket sealant for rigid metal flanges", "DEMO-L518-050", "35061000", "50 ml", "Pack", 1100),
    ("LOCTITE SF 7063 - surface preparation cleaner", "DEMO-SF7063-400", "38140090", "400 ml", "Aerosol Can", 600),
    ("LOCTITE 406 - instant adhesive for plastics and rubber", "DEMO-L406-020", "35061000", "20 g", "Bottle", 650),
    (
        "LOCTITE EA 9466 - two-part structural epoxy adhesive",
        "DEMO-EA9466-400",
        "35061000",
        "400 ml",
        "Dual Cartridge",
        5200,
    ),
    (
        "TECHNOMELT SUPRA 100 - case and carton sealing hot melt adhesive",
        "DEMO-TS100-25KG",
        "35069190",
        "25 kg sack",
        "Kg",
        280,
    ),
    (
        "TECHNOMELT DORUS KS 217 - EVA hot melt adhesive for edgebanding",
        "DEMO-TKS217-25KG",
        "35069190",
        "25 kg bag",
        "Kg",
        250,
    ),
    (
        "AQUENCE DL 1040 - water-based D4 wood assembly adhesive",
        "DEMO-ADL1040-30KG",
        "35069190",
        "30 kg pail",
        "Kg",
        180,
    ),
    ("TEROSON MS 939 - flexible adhesive and sealant, black", "DEMO-MS939-290", "32141000", "290 ml", "Cartridge", 850),
]

# code, customer, address, GSTIN, PO date, quantities by product index,
# discount, payment days, receiving area, intended purchase use
ORDERS = [
    (
        "AM6N2K",
        "Aruna Mobility Systems",
        "Plot 14, Automotive Estate|Sriperumbudur|Chennai, Tamil Nadu 602105",
        "33AAACD1011A1ZQ",
        "2026-08-18",
        [(0, 36), (1, 18), (3, 12)],
        900,
        30,
        "Powertrain assembly stores",
        "Transmission assembly and flange sealing",
    ),
    (
        "VL8Q4T",
        "Vistara Lighting Components",
        "Unit 6, Electrical Industrial Park|Balanagar|Hyderabad, Telangana 500037",
        "36AAACD1012A1ZP",
        "2026-08-27",
        [(5, 60), (6, 6), (4, 18)],
        1200,
        45,
        "Lighting assembly warehouse",
        "Luminaire housing and lens assembly",
    ),
    (
        "SP2R7D",
        "Sahyadri Paper Packaging",
        "Plot 35, Packaging Estate|GIDC Vapi|Vapi, Gujarat 396195",
        "24AAACD1013A1ZN",
        "2026-09-03",
        [(7, 750), (0, 8), (4, 16)],
        2400,
        30,
        "Dry-material receiving bay",
        "Corrugated carton sealing and line servicing",
    ),
    (
        "NW9H3B",
        "Nilgiri Woodcraft Industries",
        "Unit 21, Furniture Industrial Estate|Hosur Road|Bengaluru, Karnataka 560068",
        "29AAACD1014A1ZM",
        "2026-09-14",
        [(8, 350), (9, 240), (10, 18)],
        1800,
        30,
        "Furniture production stores",
        "Cabinet edgebanding and wood assembly",
    ),
    (
        "OP5C8F",
        "Orion Pump Engineering",
        "Plot 8, Foundry Industrial Area|Shiroli MIDC|Kolhapur, Maharashtra 416122",
        "27AAACD1015A1ZL",
        "2026-09-28",
        [(3, 24), (1, 30), (4, 24), (0, 12)],
        1500,
        45,
        "Pump assembly receiving dock",
        "Pump casing sealing and bearing retention",
    ),
    (
        "SE3V6J",
        "Samudra Electrical Enclosures",
        "Plot 19, Electrical Equipment Park|Verna Industrial Estate|Verna, Goa 403722",
        "30AAACD1016A1ZK",
        "2026-10-12",
        [(10, 72), (6, 10), (4, 20)],
        2200,
        30,
        "Enclosure assembly stores",
        "Control cabinet bonding and weather sealing",
    ),
    (
        "IM7K5P",
        "Indus Metalworks",
        "Unit 17, Metal Processing Estate|Adityapur Industrial Area|Jamshedpur, Jharkhand 832109",
        "20AAACD1017A1ZJ",
        "2026-10-15",
        [(2, 300), (4, 48), (1, 16)],
        0,
        15,
        "Chemical receiving area",
        "Machined component cleaning and repair",
    ),
    (
        "AP4D9S",
        "Avani Precision Tools",
        "Plot 11, Tooling Industrial Estate|IMT Manesar|Gurugram, Haryana 122052",
        "06AAACD1018A1ZH",
        "2026-10-20",
        [(0, 48), (1, 24), (3, 18), (5, 20)],
        2000,
        30,
        "Toolroom material stores",
        "Fixture assembly and planned tool maintenance",
    ),
    (
        "RP8B2W",
        "Riverbend Packaging Machinery",
        "Unit 4, Machinery Manufacturing Park|Sanand GIDC|Ahmedabad, Gujarat 382110",
        "24AAACD1019A1ZG",
        "2026-11-02",
        [(7, 400), (0, 20), (3, 10), (4, 30)],
        3000,
        45,
        "Machine assembly warehouse",
        "Packaging line commissioning and maintenance",
    ),
    (
        "TC6F3X",
        "Triveni Climate Systems",
        "Plot 27, Appliance Components Estate|SIPCOT Industrial Park|Ranipet, Tamil Nadu 632403",
        "33AAACD1020A1ZF",
        "2026-11-10",
        [(10, 90), (5, 36), (6, 14)],
        2500,
        30,
        "Climate equipment assembly stores",
        "HVAC panel sealing and insulation supports",
    ),
]

# One repeat order for each of the original ten customers. Customer details,
# dates and terms are read directly from the original PDFs rather than retyped.
REPEAT_ORDERS = [
    ("VA9R4C", [(0, 48), (1, 24), (4, 18)]),
    ("KP7M2D", [(3, 30), (0, 20), (4, 36)]),
    ("PE2N8F", [(5, 72), (6, 18), (10, 24)]),
    ("HP6T3G", [(7, 650), (0, 18), (4, 24)]),
    ("MF8C5H", [(8, 400), (9, 300), (10, 36)]),
    ("DM4P9J", [(2, 400), (4, 60), (0, 24)]),
    ("SH7B2K", [(10, 84), (0, 36), (5, 48)]),
    ("NT9V6L", [(7, 450), (4, 30), (0, 20)]),
    ("GE3D8M", [(10, 60), (6, 12), (0, 36)]),
    ("SI6Q4N", [(0, 32), (1, 18), (3, 16), (4, 24)]),
]


def section_text(source, heading, following):
    return source.split(heading + "\n", 1)[1].split("\n" + following, 1)[0]


def paragraph_lines(value):
    """Rejoin PDF line wraps while preserving separate bullet paragraphs."""
    lines = []
    for line in value.splitlines():
        if not lines or re.match(r"(?:- |\d+\. )", line):
            lines.append(line)
        else:
            lines[-1] += " " + line
    return "<br/>".join(escape(line) for line in lines)


def money(value):
    whole, fraction = f"{value:.2f}".split(".")
    tail, head = whole[-3:], whole[:-3]
    groups = []
    while head:
        groups.insert(0, head[-2:])
        head = head[:-2]
    return ",".join([*groups, tail]) + "." + fraction


def register_fonts():
    candidates = [
        (Path("C:/Windows/Fonts/arial.ttf"), Path("C:/Windows/Fonts/arialbd.ttf")),
        (
            Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
            Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
        ),
    ]
    for regular, bold in candidates:
        if regular.is_file() and bold.is_file():
            pdfmetrics.registerFont(TTFont("PORegular", str(regular)))
            pdfmetrics.registerFont(TTFont("POBold", str(bold)))
            return
    raise RuntimeError("Install Arial or DejaVu Sans before generating the sample PDFs.")


def make_pdf(order, source=None):
    code, company, address, gst, issued, items, discount, days, receiving, use = order
    company += " Pvt. Ltd."
    po = f"PO-2026-{code}"
    issued = date.fromisoformat(issued)
    delivery = (issued + timedelta(days=17)).strftime("%d %b %Y")
    if source:
        delivery = section_text(source, "Delivery Date", "Currency")
    stream = BytesIO()
    canvas = Canvas(stream, pagesize=A4, invariant=1)
    canvas.setTitle(f"Purchase Order {po}")
    canvas.setAuthor(company)
    width, height = A4
    left, right = 28, width - 28
    body = ParagraphStyle("body", fontName="PORegular", fontSize=8.2, leading=11, textColor=INK)
    small = ParagraphStyle("small", parent=body, fontSize=7, leading=9, textColor=MUTED)
    bold = ParagraphStyle("bold", parent=body, fontName="POBold")
    numeric = ParagraphStyle("numeric", parent=body, alignment=TA_RIGHT)

    def text(value, x, top, style=body, max_width=250):
        para = Paragraph(value, style)
        _, used = para.wrap(max_width, height)
        para.drawOn(canvas, x, height - top - used)
        return used

    def line(top):
        canvas.setStrokeColor(LINE)
        canvas.setLineWidth(0.5)
        canvas.line(left, height - top, right, height - top)

    def section(label, x, top):
        text(label, x, top, ParagraphStyle("section", parent=bold, fontSize=7.5, textColor=colors.HexColor("#24517a")))

    text("Purchase Order", left, 26, ParagraphStyle("title", parent=bold, fontSize=24, leading=28))
    text("PO NUMBER", right - 145, 26, small, 145)
    text(po, right - 145, 40, bold, 145)
    line(68)
    for x, label, value in [
        (left, "PO Date", issued.strftime("%d %b %Y")),
        (208, "Delivery Date", delivery),
        (388, "Currency", "INR"),
    ]:
        text(label, x, 77, small)
        text(value, x, 91)
    line(113)
    buyer_address = escape(address).replace("|", "<br/>") + "<br/>India"
    for x, label, name, addr, tax in [
        (left, "CUSTOMER", company, buyer_address, gst),
        (
            306,
            "SUPPLIER",
            "Henkel India Pvt. Ltd.",
            "Henkel House, Off Western Express Highway<br/>Mumbai, Maharashtra<br/>India",
            "27AAACH1234B1ZB",
        ),
    ]:
        section(label, x, 123)
        used = text(escape(name), x, 140, bold, 247)
        used += text(addr, x, 145 + used, max_width=247)
        text(f"GSTIN {tax}", x, 152 + used, small, 247)
    line(233)
    section("BILL TO", left, 244)
    used = text(escape(company), left, 261, bold, 248)
    text(buyer_address, left, 266 + used, max_width=248)
    section("SHIP TO", 306, 244)
    ship_name = company + " - " + receiving
    ship_address = buyer_address
    if source:
        ship_lines = section_text(source, "SHIP TO", "ORDER ITEMS").splitlines()
        address_start = next(i for i, line in enumerate(ship_lines) if re.match(r"(?:Plot|Unit|Plant|Assembly) ", line))
        ship_name = " ".join(ship_lines[:address_start])
        ship_address = "<br/>".join(escape(line) for line in ship_lines[address_start:])
    used = text(escape(ship_name), 306, 261, bold, 247)
    text(ship_address, 306, 266 + used, max_width=247)
    section("ORDER ITEMS", left, 353)
    rows = [
        [
            Paragraph(label, small)
            for label in ["No.", "Product / Details", "Quantity", "Unit Price<br/>(INR)", "Tax", "Amount<br/>(INR)"]
        ]
    ]
    subtotal = Decimal(0)
    for index, (product_index, qty) in enumerate(items, 1):
        description, sku, hsn, pack, unit, price = PRODUCTS[product_index]
        amount = Decimal(qty) * Decimal(price)
        subtotal += amount
        detail = [
            Paragraph(escape(description), bold),
            Paragraph(f"Product Code: {sku}", small),
            Paragraph(f"HSN: {hsn} | Pack Size: {pack}", small),
        ]
        rows.append(
            [
                Paragraph(str(index), body),
                detail,
                [Paragraph(str(qty), numeric), Paragraph(unit, small)],
                Paragraph(money(price), numeric),
                Paragraph("18%", numeric),
                Paragraph(money(amount), numeric),
            ]
        )
    table = Table(rows, colWidths=[25, 259, 51, 72, 35, right - left - 442])
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), PALE),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 4),
                ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
                ("LINEBELOW", (0, 0), (-1, -1), 0.4, LINE),
            ]
        )
    )
    _, table_height = table.wrap(right - left, height)
    table.drawOn(canvas, left, height - 371 - table_height)
    top = 371 + table_height + 12
    section("PAYMENT TERMS", left, top)
    text(
        paragraph_lines(section_text(source, "PAYMENT TERMS", "Subtotal"))
        if source
        else f"Net {days} days from delivery.<br/>Payment method: NEFT/RTGS.<br/>Quote the PO number with the payment advice.",
        left,
        top + 17,
        max_width=320,
    )
    tax = ((subtotal - Decimal(discount)) * Decimal("0.18")).quantize(Decimal("0.01"))
    total = subtotal - Decimal(discount) + tax
    for index, (label, value) in enumerate(
        [
            ("Subtotal", money(subtotal)),
            ("Discount Amount", money(discount)),
            ("Tax Rate", "18%"),
            ("Tax Amount", money(tax)),
        ]
    ):
        text(label, 389, top + index * 17, max_width=90)
        text(value, 479, top + index * 17, numeric, right - 479)
    line(top + 77)
    text("Grand Total", 389, top + 84, bold, 90)
    text(
        "₹" + money(total),
        472,
        top + 82,
        ParagraphStyle("total", parent=numeric, fontName="POBold", fontSize=11, leading=14),
        right - 472,
    )
    section("DELIVERY INSTRUCTIONS", left, top + 121)
    end_left = text(
        paragraph_lines(section_text(source, "DELIVERY INSTRUCTIONS", "NOTES"))
        if source
        else f"- Deliver to {escape(receiving.lower())}.<br/>- Receive on weekdays between 09:00 and 16:00.<br/>- Notify procurement one day before arrival.",
        left,
        top + 139,
        max_width=252,
    )
    section("NOTES", 306, top + 121)
    end_right = text(
        paragraph_lines(source.split("NOTES\n", 1)[1].split("\nPO-2026-", 1)[0])
        if source
        else f"- Intended purchase use: {escape(use)}.<br/>- Supply sealed original packs with legible batch labels.<br/>- Include applicable safety and technical data sheets.",
        306,
        top + 139,
        max_width=247,
    )
    if top + 139 + max(end_left, end_right) > 790:
        raise ValueError(f"Content exceeds the single-page layout for {po}")
    line(804)
    text(po, left, 811, small)
    text("1 / 1", right - 30, 811, small, 30)
    canvas.save()
    return stream.getvalue(), po, company, total


def main():
    register_fonts()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with ZipFile(ARCHIVE) as source:
        existing = {
            name: source.read(name) for name in source.namelist() if name.endswith(".pdf") and int(name[:2]) <= 20
        }
        originals = {
            name: source.read(name)
            for name in source.namelist()
            if name[:2].isdigit() and 1 <= int(name[:2]) <= 10 and name.endswith(".pdf")
        }
    if len(originals) != 10:
        raise ValueError("Expected the original ten numbered PDFs in the download archive")
    files = dict(originals)
    for index, order in enumerate(ORDERS, 11):
        pdf, po, company, total = make_pdf(order)
        name = f"{index:02}_{order[0]}_{order[1].replace(' ', '_')}.pdf"
        extracted = PdfReader(BytesIO(pdf))
        assert len(extracted.pages) == 1
        content = extracted.pages[0].extract_text()
        assert all(value in content for value in [po, company, money(total), "Henkel India Pvt. Ltd."])
        (OUTPUT / name).write_bytes(pdf)
        files[name] = pdf
    # Preserve every previously downloadable file, including embedded fonts.
    files.update(existing)
    for index, (original_name, (code, items)) in enumerate(zip(sorted(originals), REPEAT_ORDERS, strict=True), 21):
        source = PdfReader(BytesIO(originals[original_name])).pages[0].extract_text()
        buyer = section_text(source, "CUSTOMER", "SUPPLIER").splitlines()
        company = buyer[0]
        gst = buyer[-1].removeprefix("GSTIN ")
        address = "|".join(buyer[1:-2])
        issued = datetime.strptime(section_text(source, "PO Date", "Delivery Date"), "%d %b %Y").date().isoformat()
        discount = Decimal(re.search(r"Discount Amount\s+([\d,.]+)", source)[1].replace(",", ""))
        order = (code, company.removesuffix(" Pvt. Ltd."), address, gst, issued, items, discount, 30, "", "")
        pdf, po, _, total = make_pdf(order, source=source)
        name = f"{index:02}_{code}_{original_name.split('_', 2)[2]}"
        reader = PdfReader(BytesIO(pdf))
        content = reader.pages[0].extract_text()
        assert len(reader.pages) == 1
        assert all(value in content for value in [po, company, gst, money(total)])
        (OUTPUT / name).write_bytes(pdf)
        files[name] = pdf
    assert len(files) == 30 and len(set(files.values())) == 30
    result = BytesIO()
    with ZipFile(result, "w", ZIP_DEFLATED) as archive:
        for name, data in sorted(files.items()):
            info = ZipInfo(name, date_time=(2026, 10, 15, 0, 0, 0))
            info.compress_type = ZIP_DEFLATED
            archive.writestr(info, data)
    with ZipFile(BytesIO(result.getvalue())) as archive:
        assert archive.testzip() is None and len(archive.namelist()) == 30
        assert all(archive.read(name) == data for name, data in existing.items())
    ARCHIVE.write_bytes(result.getvalue())
    print("Verified 30 unique PDFs; existing twenty preserved byte-for-byte; ten repeat customers.")


if __name__ == "__main__":
    main()
