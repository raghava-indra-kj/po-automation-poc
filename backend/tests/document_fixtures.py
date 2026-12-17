"""Small synthetic readable files; no customer documents or credentials in tests."""

from io import BytesIO
from zipfile import ZipFile

from docx import Document
from openpyxl import Workbook
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject


def pdf_bytes(*, text: str | None = "Purchase Order 2026-017") -> bytes:
    writer = PdfWriter()
    page = writer.add_blank_page(width=500, height=700)
    if text is not None:
        font = DictionaryObject(
            {
                NameObject("/Type"): NameObject("/Font"),
                NameObject("/Subtype"): NameObject("/Type1"),
                NameObject("/BaseFont"): NameObject("/Helvetica"),
            }
        )
        reference = writer._add_object(font)
        page[NameObject("/Resources")] = DictionaryObject(
            {
                NameObject("/Font"): DictionaryObject({NameObject("/F1"): reference}),
            }
        )
        stream = DecodedStreamObject()
        stream.set_data(f"BT /F1 16 Tf 60 600 Td ({text}) Tj ET".encode("ascii"))
        page[NameObject("/Contents")] = writer._add_object(stream)
    output = BytesIO()
    writer.write(output)
    return output.getvalue()


def docx_bytes() -> bytes:
    document = Document()
    document.sections[0].header.paragraphs[0].text = "Buyer: Demo Distributors"
    document.add_paragraph("Purchase Order PO-7")
    table = document.add_table(rows=2, cols=2)
    table.cell(0, 0).text = "Item Code"
    table.cell(0, 1).text = "Quantity"
    table.cell(1, 0).text = "HC-1N"
    table.cell(1, 1).text = "24"
    document.add_paragraph("Total INR 5000")
    stream = BytesIO()
    document.save(stream)
    return stream.getvalue()


def xlsx_bytes() -> bytes:
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Order"
    sheet.append(["PO Number", "PO-33", "Quantity"])
    sheet.append(["Hair Color", "HC-1N", 24])
    sheet["D2"] = "=SUM(10,14)"
    sheet["E2"] = "=SUM(1,2)"
    second = workbook.create_sheet("Delivery")
    second["A1"] = "Warehouse 2"
    stream = BytesIO()
    workbook.save(stream)
    workbook.close()
    # openpyxl writes formulas without caches. Add a saved result for D2 only.
    cached = BytesIO()
    with ZipFile(stream) as source, ZipFile(cached, "w") as target:
        for entry in source.infolist():
            content = source.read(entry)
            if entry.filename == "xl/worksheets/sheet1.xml":
                content = content.replace(b"<f>SUM(10,14)</f><v></v>", b"<f>SUM(10,14)</f><v>24</v>")
            target.writestr(entry, content)
    return cached.getvalue()
