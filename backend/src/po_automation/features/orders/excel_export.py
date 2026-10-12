"""Styled Excel exports of accepted purchase orders, preserving stored values."""

import re
from collections.abc import Iterable, Sequence
from datetime import date, datetime
from decimal import Decimal
from io import BytesIO
from math import ceil
from pathlib import Path
from tempfile import SpooledTemporaryFile
from typing import BinaryIO, cast

from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE, Cell, WriteOnlyCell
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet._write_only import WriteOnlyWorksheet
from openpyxl.worksheet.worksheet import Worksheet

from .contracts import OrderDetails

XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
MONEY_FORMAT = "#,##0.00"
RATE_FORMAT = '0.####"%"'
HEADER_FILL = PatternFill("solid", fgColor="153A5B")
HEADER_FONT = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
SECTION_FILL = PatternFill("solid", fgColor="E9EFF7")
STRIPE_FILL = PatternFill("solid", fgColor="F4F7FB")
TOTAL_FILL = PatternFill("solid", fgColor="E0EEF5")
BODY_FONT = Font(name="Calibri", size=11, color="243746")
LABEL_FONT = Font(name="Calibri", size=11, bold=True, color="153A5B")
ROW_BORDER = Border(bottom=Side(style="hair", color="DFE6ED"))
EXCEL_MAX_DATA_ROWS = 1_048_575  # Reserve one row for column headings.
ITEM_COLUMNS = [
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
type ExcelValue = str | int | Decimal | date | None


class ExcelExportTooLarge(ValueError):
    """The complete export cannot fit within Excel's worksheet row limit."""


def validate_export_size(order_count: int, item_count: int) -> None:
    if max(order_count, item_count) > EXCEL_MAX_DATA_ROWS:
        raise ExcelExportTooLarge("The export exceeds Excel's worksheet row limit.")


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
    cell.font = BODY_FONT
    cell.border = ROW_BORDER
    cell.alignment = Alignment(
        vertical="top", wrap_text=True, horizontal="right" if isinstance(value, (int, Decimal)) else "left"
    )


def _text_height(value: ExcelValue, width: int) -> float:
    if not isinstance(value, str):
        return 24
    lines = sum(max(1, ceil(len(line) / width)) for line in value.split("\n"))
    return min(409, max(24, lines * 15 + 8))


def _section(sheet: Worksheet, label: str, fields: list[tuple[str, ExcelValue, str | None]]) -> None:
    row = sheet.max_row + 1
    sheet.merge_cells(start_row=row, start_column=1, end_row=row, end_column=2)
    heading = sheet.cell(row, 1, label)
    heading.font = LABEL_FONT
    heading.fill = SECTION_FILL
    sheet.cell(row, 2).fill = SECTION_FILL
    sheet.row_dimensions[row].height = 25
    for label, value, number_format in fields:
        row += 1
        sheet.cell(row, 1, label).font = LABEL_FONT
        sheet.cell(row, 1).border = ROW_BORDER
        sheet.cell(row, 1).alignment = Alignment(vertical="top")
        _set_value(sheet.cell(row, 2), value, number_format)
        if label == "Grand Total (INR)":
            for cell in sheet[row]:
                cell.fill = TOTAL_FILL
                cell.font = Font(name="Calibri", size=13, bold=True, color="153A5B")
        sheet.row_dimensions[row].height = _text_height(value, 75)


def build_order_excel(order: OrderDetails) -> bytes:
    po = order.po
    workbook = Workbook()
    workbook.properties.creator = "PO Automation"
    workbook.properties.title = f"Purchase Order — {po.po_number}"
    try:
        details = workbook.active
        assert details is not None
        details.title = "Order Details"
        details.sheet_properties.tabColor = "153A5B"
        details.sheet_view.showGridLines = False
        details.column_dimensions["A"].width = 28
        details.column_dimensions["B"].width = 85
        details.merge_cells("A1:B1")
        details["A1"] = "Purchase Order"
        details["A1"].font = Font(name="Calibri", size=20, bold=True, color="153A5B")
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
        items.sheet_view.showGridLines = False
        items.sheet_properties.tabColor = "2E7894"
        columns = ITEM_COLUMNS
        for column, (label, _field, width, _format) in enumerate(columns, 1):
            cell = items.cell(1, column, label)
            cell.font = HEADER_FONT
            cell.fill = HEADER_FILL
            cell.alignment = Alignment(vertical="center", wrap_text=True)
            items.column_dimensions[cell.column_letter].width = width
        items.row_dimensions[1].height = 40
        for row, item in enumerate(po.items, 2):
            for column, (_label, field, _width, number_format) in enumerate(columns, 1):
                _set_value(items.cell(row, column), getattr(item, field), number_format)
                if row % 2 == 0:
                    items.cell(row, column).fill = STRIPE_FILL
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


def _streaming_sheet(
    workbook: Workbook, title: str, columns: Sequence[tuple[str, int, str | None]], freeze: str
) -> WriteOnlyWorksheet:
    sheet = workbook.create_sheet(title)
    sheet.sheet_properties.tabColor = "153A5B" if title == "Purchase Orders" else "2E7894"
    sheet.freeze_panes = freeze
    sheet.sheet_view.showGridLines = False
    sheet.print_title_rows = "1:1"
    sheet.page_setup.orientation = "landscape"
    sheet.page_setup.paperSize = Worksheet.PAPERSIZE_A4
    sheet.page_setup.fitToWidth = 1
    sheet.page_setup.fitToHeight = 0
    sheet.sheet_properties.pageSetUpPr.fitToPage = True
    headings = []
    for column, (label, width, _format) in enumerate(columns, 1):
        sheet.column_dimensions[get_column_letter(column)].width = width
        cell = WriteOnlyCell(sheet, label)
        cell.font = HEADER_FONT
        cell.fill = HEADER_FILL
        cell.alignment = Alignment(vertical="center", wrap_text=True)
        headings.append(cell)
    sheet.row_dimensions[1].height = 40
    sheet.append(headings)
    return sheet


def _append_export_row(
    sheet: WriteOnlyWorksheet,
    values: list[ExcelValue],
    columns: Sequence[tuple[str, int, str | None]],
    *,
    stripe: bool,
    row_number: int,
) -> None:
    cells = []
    for value, (label, _width, number_format) in zip(values, columns, strict=True):
        cell = WriteOnlyCell(sheet)
        _set_value(cell, value, number_format)
        if stripe:
            cell.fill = STRIPE_FILL
        if label == "Grand Total (INR)":
            cell.font = LABEL_FONT
        cells.append(cell)
    # WriteOnlyWorksheet borrows Worksheet._setup and its metadata at runtime.
    row_dimensions = cast(Worksheet, sheet).row_dimensions
    row_dimensions[row_number].height = max(
        _text_height(value, width - 2) for value, (_label, width, _format) in zip(values, columns, strict=True)
    )
    try:
        sheet.append(cells)
    finally:
        # The row is already written to XML; do not retain every row's metadata.
        del row_dimensions[row_number]


def write_orders_excel(orders: Iterable[OrderDetails], output: BinaryIO | SpooledTemporaryFile[bytes]) -> None:
    """Write all accepted snapshots without retaining all worksheet cells in memory."""
    order_columns = [
        ("Order ID", 16, None),
        ("PO Number", 24, None),
        ("PO Date", 18, None),
        ("Currency", 12, None),
        ("Created At (UTC)", 24, None),
        ("Item Count", 14, "0"),
        ("Customer Name", 32, None),
        ("Customer GSTIN", 24, None),
        ("Customer Address", 45, None),
        ("Supplier Name", 32, None),
        ("Supplier GSTIN", 24, None),
        ("Supplier Address", 45, None),
        ("Billing Name", 32, None),
        ("Billing Address", 45, None),
        ("Shipping Name", 32, None),
        ("Shipping Address", 45, None),
        ("Subtotal (INR)", 22, MONEY_FORMAT),
        ("Discount Amount (INR)", 22, MONEY_FORMAT),
        ("Tax Rate", 16, RATE_FORMAT),
        ("Tax Amount (INR)", 22, MONEY_FORMAT),
        ("Grand Total (INR)", 22, MONEY_FORMAT),
        ("Delivery Date", 18, None),
        ("Delivery Instructions", 55, None),
        ("Payment Terms", 55, None),
        ("Notes", 55, None),
    ]
    item_columns = [("Order ID", 16, None), ("PO Number", 24, None), ("Customer Name", 32, None)] + [
        (label, width, number_format) for label, _field, width, number_format in ITEM_COLUMNS
    ]
    workbook = Workbook(write_only=True)
    workbook.properties.creator = "PO Automation"
    workbook.properties.title = "Purchase Orders"
    try:
        details = _streaming_sheet(workbook, "Purchase Orders", order_columns, "C2")
        items = _streaming_sheet(workbook, "Line Items", item_columns, "D2")
        order_count = item_count = written_items = 0
        for order in orders:
            order_count += 1
            item_count += len(order.po.items)
            validate_export_size(order_count, item_count)
            po = order.po
            _append_export_row(
                details,
                [
                    str(order.id),
                    po.po_number,
                    po.po_date,
                    po.currency,
                    order.created_at.replace(tzinfo=None),
                    len(po.items),
                    po.buyer.name,
                    po.buyer.gstin,
                    po.buyer.address,
                    po.supplier.name,
                    po.supplier.gstin,
                    po.supplier.address,
                    po.bill_to.name,
                    po.bill_to.address,
                    po.ship_to.name,
                    po.ship_to.address,
                    po.totals.subtotal,
                    po.totals.discount_amount,
                    po.totals.tax_rate,
                    po.totals.tax_amount,
                    po.totals.grand_total,
                    po.requested_delivery_date,
                    po.delivery_instructions,
                    po.payment_terms,
                    po.notes,
                ],
                order_columns,
                stripe=order_count % 2 == 1,
                row_number=order_count + 1,
            )
            for item in po.items:
                written_items += 1
                _append_export_row(
                    items,
                    [str(order.id), po.po_number, po.buyer.name]
                    + [getattr(item, field) for _label, field, _width, _format in ITEM_COLUMNS],
                    item_columns,
                    stripe=written_items % 2 == 1,
                    row_number=written_items + 1,
                )
        for sheet, last_column, count in [(details, "Y", order_count), (items, "M", item_count)]:
            metadata = cast(Worksheet, sheet)
            metadata.auto_filter.ref = f"A1:{last_column}{count + 1}"
            metadata.print_area = metadata.auto_filter.ref
        workbook.save(output)
    finally:
        # openpyxl only removes streaming XML tempfiles during a successful save.
        for sheet in workbook.worksheets:
            if not sheet.closed:
                sheet.close()
            if sheet._writer is not None and Path(sheet._writer.out).exists():
                sheet._writer.cleanup()
        workbook.close()
