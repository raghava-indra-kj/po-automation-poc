"""Excel presentation of an accepted order, without changing its stored values."""

import re
from datetime import date, datetime
from decimal import Decimal
from io import BytesIO
from math import ceil

from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE, Cell
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.worksheet import Worksheet

from .contracts import OrderDetails

XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
MONEY_FORMAT = "#,##0.00"
RATE_FORMAT = '0.####"%"'
HEADER_FILL = PatternFill("solid", fgColor="E9EFF7")
HEADER_FONT = Font(bold=True, color="153A5B")
type ExcelValue = str | int | Decimal | date | None


def order_export_filename(order: OrderDetails) -> str:
    reference = re.sub(r"[^A-Za-z0-9._-]+", "_", order.po.po_number or "").strip("._-")
    return f"Purchase-Order-{reference or order.id}.xlsx"


def _set_value(cell: Cell, value: ExcelValue, number_format: str | None = None) -> None:
    # Excel numbers have 15 significant digits; preserve larger values as text.
    if isinstance(value, Decimal) and len(value.normalize().as_tuple().digits) > 15:
        value = format(value, "f")
    if isinstance(value, str):
        cell.value = ILLEGAL_CHARACTERS_RE.sub("", value)
        cell.data_type = "s"  # Imported text beginning with '=' must never become a formula.
        cell.number_format = "@"
    else:
        cell.value = value
        if number_format:
            cell.number_format = number_format
        elif isinstance(value, datetime):
            cell.number_format = "dd mmm yyyy hh:mm"
        elif isinstance(value, date):
            cell.number_format = "dd mmm yyyy"
    cell.alignment = Alignment(vertical="top", wrap_text=True)


def _text_height(value: ExcelValue, width: int) -> float:
    if not isinstance(value, str):
        return 24
    lines = sum(max(1, ceil(len(line) / width)) for line in value.split("\n"))
    return min(409, max(24, lines * 15 + 8))


def _section(sheet: Worksheet, label: str, fields: list[tuple[str, ExcelValue, str | None]]) -> None:
    row = sheet.max_row + 1
    sheet.merge_cells(start_row=row, start_column=1, end_row=row, end_column=2)
    heading = sheet.cell(row, 1, label)
    heading.font = HEADER_FONT
    heading.fill = HEADER_FILL
    sheet.row_dimensions[row].height = 25
    for label, value, number_format in fields:
        row += 1
        sheet.cell(row, 1, label).font = Font(bold=True)
        sheet.cell(row, 1).alignment = Alignment(vertical="top")
        _set_value(sheet.cell(row, 2), value, number_format)
        sheet.row_dimensions[row].height = _text_height(value, 75)


def build_order_excel(order: OrderDetails) -> bytes:
    po = order.po
    workbook = Workbook()
    try:
        details = workbook.active
        assert details is not None
        details.title = "Order Details"
        details.sheet_view.showGridLines = False
        details.column_dimensions["A"].width = 28
        details.column_dimensions["B"].width = 85
        details.merge_cells("A1:B1")
        details["A1"] = "Purchase Order"
        details["A1"].font = Font(size=18, bold=True, color="153A5B")
        details.row_dimensions[1].height = 32
        _section(
            details,
            "Order Details",
            [
                ("PO Number", po.po_number, None),
                ("PO Date", po.po_date, None),
                ("Currency", po.currency, None),
                ("Created At (UTC)", order.created_at.replace(tzinfo=None), None),
            ],
        )
        _section(
            details,
            "Customer & Supplier",
            [
                ("Customer Name", po.buyer.name, None),
                ("Customer GSTIN", po.buyer.gstin, None),
                ("Customer Address", po.buyer.address, None),
                ("Supplier Name", po.supplier.name, None),
                ("Supplier GSTIN", po.supplier.gstin, None),
                ("Supplier Address", po.supplier.address, None),
            ],
        )
        _section(
            details,
            "Billing & Shipping",
            [
                ("Billing Name", po.bill_to.name, None),
                ("Billing Address", po.bill_to.address, None),
                ("Shipping Name", po.ship_to.name, None),
                ("Shipping Address", po.ship_to.address, None),
            ],
        )
        _section(
            details,
            "Totals",
            [
                ("Subtotal (INR)", po.totals.subtotal, MONEY_FORMAT),
                ("Discount Amount (INR)", po.totals.discount_amount, MONEY_FORMAT),
                ("Tax Rate", po.totals.tax_rate, RATE_FORMAT),
                ("Tax Amount (INR)", po.totals.tax_amount, MONEY_FORMAT),
                ("Grand Total (INR)", po.totals.grand_total, MONEY_FORMAT),
            ],
        )
        _section(
            details,
            "Delivery & Terms",
            [
                ("Delivery Date", po.requested_delivery_date, None),
                ("Delivery Instructions", po.delivery_instructions, None),
                ("Payment Terms", po.payment_terms, None),
                ("Notes", po.notes, None),
            ],
        )
        details.freeze_panes = "B3"
        details.print_options.horizontalCentered = True
        details.page_setup.orientation = "portrait"
        details.page_setup.paperSize = details.PAPERSIZE_A4
        details.page_setup.fitToWidth = 1
        details.page_setup.fitToHeight = 0
        details.sheet_properties.pageSetUpPr.fitToPage = True
        details.print_area = f"A1:B{details.max_row}"

        items = workbook.create_sheet("Line Items")
        columns = [
            ("Line Number", "line_number", 12, "0"),
            ("Product Code", "product_code", 22, None),
            ("Description", "description", 55, None),
            ("HSN Code", "hsn_code", 16, None),
            ("Quantity", "quantity", 16, "0.###"),
            ("Unit", "uom", 14, None),
            ("Pack Size", "pack_size", 18, None),
            ("Unit Price (INR)", "unit_price", 22, "#,##0.00##"),
            ("Tax Rate", "tax_rate", 16, RATE_FORMAT),
            ("Amount (INR)", "line_amount", 22, MONEY_FORMAT),
        ]
        for column, (label, _field, width, _format) in enumerate(columns, 1):
            cell = items.cell(1, column, label)
            cell.font = HEADER_FONT
            cell.fill = HEADER_FILL
            cell.alignment = Alignment(vertical="center", wrap_text=True)
            items.column_dimensions[cell.column_letter].width = width
        items.row_dimensions[1].height = 30
        for row, item in enumerate(po.items, 2):
            for column, (_label, field, _width, number_format) in enumerate(columns, 1):
                _set_value(items.cell(row, column), getattr(item, field), number_format)
            items.row_dimensions[row].height = _text_height(item.description, 50)
        items.freeze_panes = "A2"
        items.auto_filter.ref = f"A1:J{items.max_row}"
        items.print_title_rows = "1:1"
        items.page_setup.orientation = "landscape"
        items.page_setup.paperSize = items.PAPERSIZE_A4
        items.page_setup.fitToWidth = 1
        items.page_setup.fitToHeight = 0
        items.sheet_properties.pageSetUpPr.fitToPage = True
        items.print_area = f"A1:J{items.max_row}"
        with BytesIO() as output:
            workbook.save(output)
            return output.getvalue()
    finally:
        workbook.close()
