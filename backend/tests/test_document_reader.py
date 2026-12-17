"""Exercise readable text extraction without depending on customer files."""

from pathlib import Path

import pytest
from document_fixtures import docx_bytes, pdf_bytes, xlsx_bytes

from po_automation.features.documents.contracts import DocumentKind, DocumentReadFailure
from po_automation.features.documents.reader import read_document_text


@pytest.mark.parametrize(
    ("filename", "contents", "kind", "expected", "sections"),
    [
        ("purchase.pdf", pdf_bytes(), "pdf", ("[Page 1]", "Purchase Order 2026-017"), 1),
        (
            "purchase.docx",
            docx_bytes(),
            "docx",
            ("Buyer: Demo Distributors", "Purchase Order PO-7", "HC-1N | 24", "Total INR 5000"),
            4,
        ),
        (
            "purchase.xlsx",
            xlsx_bytes(),
            "xlsx",
            ("[Sheet: Order]", "B1: PO-33", "D2: 24", "[Sheet: Delivery]"),
            2,
        ),
    ],
    ids=["pdf", "docx", "xlsx"],
)
def test_text_parsing_preserves_pdf_pages_docx_tables_and_excel_coordinates(
    tmp_path: Path,
    filename: str,
    contents: bytes,
    kind: DocumentKind,
    expected: tuple[str, ...],
    sections: int,
) -> None:
    path = tmp_path / filename
    path.write_bytes(contents)
    result = read_document_text(path, kind)
    assert result.section_count == sections
    for snippet in expected:
        assert snippet in result.text
    if kind == "xlsx":
        assert "=SUM(" not in result.text
        assert "E2:" not in result.text  # The second formula has no saved result.


def test_scanned_pdf_without_text_is_not_assumed_to_be_not_po(tmp_path: Path) -> None:
    path = tmp_path / "scanned.pdf"
    path.write_bytes(pdf_bytes(text=None))
    with pytest.raises(DocumentReadFailure) as failure:
        read_document_text(path, "pdf")
    assert failure.value.code == "document.no_text"
    assert not failure.value.retryable


def test_document_text_limit_does_not_silently_truncate(tmp_path: Path) -> None:
    path = tmp_path / "order.docx"
    path.write_bytes(docx_bytes())
    with pytest.raises(DocumentReadFailure) as failure:
        read_document_text(path, "docx", max_characters=20)
    assert failure.value.code == "document.text_limit"


def test_broken_file_returns_sanitized_processing_failure(tmp_path: Path) -> None:
    path = tmp_path / "order.pdf"
    path.write_bytes(b"private customer document bytes")
    with pytest.raises(DocumentReadFailure) as failure:
        read_document_text(path, "pdf")
    assert failure.value.code == "document.read_failed"
    assert "private" not in failure.value.message


def test_xlsx_row_limit_fails_before_expensive_iteration(tmp_path: Path) -> None:
    from openpyxl import Workbook

    path = tmp_path / "huge.xlsx"
    book = Workbook()
    sheet = book.active
    sheet.cell(row=5001, column=1, value="far row")
    book.save(path)
    book.close()
    with pytest.raises(DocumentReadFailure) as failure:
        read_document_text(path, "xlsx")
    assert failure.value.code == "document.row_limit"


def test_hidden_excel_sheets_are_not_included_in_the_submitted_order(tmp_path: Path) -> None:
    from openpyxl import Workbook

    book = Workbook()
    book.active["A1"] = "Purchase Order CURRENT"
    hidden = book.create_sheet("Historical order")
    hidden["A1"] = "Purchase Order OLD"
    hidden.sheet_state = "hidden"
    path = tmp_path / "order.xlsx"
    book.save(path)
    book.close()
    result = read_document_text(path, "xlsx")
    assert result.section_count == 1
    assert "CURRENT" in result.text
    assert "OLD" not in result.text
