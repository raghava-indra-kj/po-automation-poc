"""Text and cell-layout extraction for readable PDF, DOCX and XLSX inputs.

This layer does not identify or interpret purchase orders. Step 4 consumes the
returned source text for PO/NOT_PO classification; Step 5 extracts PO fields.
"""

from collections.abc import Iterable
from pathlib import Path

from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph
from openpyxl import load_workbook
from pypdf import PdfReader

from .contracts import DocumentKind, DocumentReadFailure, DocumentText

MAX_PDF_PAGES = 100
MAX_XLSX_SHEETS = 30
MAX_XLSX_ROWS = 5000
MAX_XLSX_COLUMNS = 200
MAX_XLSX_CELLS = 50000
MAX_EXTRACTED_CHARACTERS = 250_000


class _TextCollector:
    def __init__(self, *, max_characters: int) -> None:
        self.parts: list[str] = []
        self.length = 0
        self.max_characters = max_characters

    def add(self, value: str) -> None:
        if not value.strip():
            return
        self.length += len(value) + 1
        if self.length > self.max_characters:
            raise DocumentReadFailure("document.text_limit", "Document contains too much text to process.")
        self.parts.append(value)

    def text(self) -> str:
        content = "\n".join(self.parts).strip()
        if not content:
            raise DocumentReadFailure("document.no_text", "The document has no readable text.")
        return content


def _read_pdf(path: Path, collector: _TextCollector) -> int:
    with path.open("rb") as stream:
        pdf = PdfReader(stream, strict=False)
        if pdf.is_encrypted:
            raise DocumentReadFailure("document.encrypted", "Password-protected PDFs are not supported.")
        count = len(pdf.pages)
        if count > MAX_PDF_PAGES:
            raise DocumentReadFailure("document.page_limit", "PDF page count exceeds the processing limit.")
        for number, page in enumerate(pdf.pages, start=1):
            content = page.extract_text() or ""
            if content.strip():
                collector.add(f"[Page {number}]")
                collector.add(content.strip())
    return count


def _add_word_blocks(blocks: Iterable[Paragraph | Table], collector: _TextCollector) -> int:
    count = 0
    for block in blocks:
        if isinstance(block, Paragraph):
            if block.text.strip():
                count += 1
                collector.add(block.text.strip())
        elif isinstance(block, Table):
            count += 1
            for row in block.rows:
                collector.add(" | ".join(cell.text.replace("\n", " / ").strip() for cell in row.cells))
    return count


def _read_docx(path: Path, collector: _TextCollector) -> int:
    document = Document(str(path))
    count = 0
    seen_headers: set[str] = set()
    for section in document.sections:
        # A PO's customer/brand is sometimes placed in the Word page header.
        header = section.header
        signature = "\n".join(p.text for p in header.paragraphs)
        if signature.strip() and signature not in seen_headers:
            seen_headers.add(signature)
            count += _add_word_blocks(header.iter_inner_content(), collector)
    count += _add_word_blocks(document.iter_inner_content(), collector)
    seen_footers: set[str] = set()
    for section in document.sections:
        footer = section.footer
        signature = "\n".join(p.text for p in footer.paragraphs)
        if signature.strip() and signature not in seen_footers:
            seen_footers.add(signature)
            count += _add_word_blocks(footer.iter_inner_content(), collector)
    return count


def _read_xlsx(path: Path, collector: _TextCollector) -> int:
    # Read saved formula results without evaluating the workbook or following external links.
    workbook = load_workbook(path, read_only=True, data_only=True, keep_links=False)
    try:
        if len(workbook.sheetnames) > MAX_XLSX_SHEETS:
            raise DocumentReadFailure("document.sheet_limit", "Workbook contains too many worksheets.")
        total_cells = 0
        # Hidden sheets can contain historical orders or calculation helpers, not the submitted PO.
        visible_sheets = [sheet for sheet in workbook.worksheets if sheet.sheet_state == "visible"]
        for sheet in visible_sheets:
            collector.add(f"[Sheet: {sheet.title}]")
            if sheet.max_row > MAX_XLSX_ROWS:
                raise DocumentReadFailure("document.row_limit", "Worksheet exceeds the row processing limit.")
            if sheet.max_column > MAX_XLSX_COLUMNS:
                raise DocumentReadFailure("document.column_limit", "Worksheet exceeds the column processing limit.")
            for row in sheet.iter_rows():
                cells: list[str] = []
                for cell in row:
                    if cell.value is None:
                        continue
                    total_cells += 1
                    if total_cells > MAX_XLSX_CELLS:
                        raise DocumentReadFailure("document.cell_limit", "Workbook contains too many populated cells.")
                    value = str(cell.value).replace("\n", " / ").strip()
                    if value:
                        cells.append(f"{cell.coordinate}: {value}")
                if cells:
                    collector.add(" | ".join(cells))
        return len(visible_sheets)
    finally:
        workbook.close()


def read_document_text(
    path: Path, kind: DocumentKind, *, max_characters: int = MAX_EXTRACTED_CHARACTERS
) -> DocumentText:
    """Extract source text safely, without converting a failed parse into a PO decision."""
    collector = _TextCollector(max_characters=max_characters)
    try:
        if kind == "pdf":
            sections = _read_pdf(path, collector)
        elif kind == "docx":
            sections = _read_docx(path, collector)
        elif kind == "xlsx":
            sections = _read_xlsx(path, collector)
        else:
            raise DocumentReadFailure("document.unsupported", "Unsupported document format.")
        return DocumentText(text=collector.text(), kind=kind, section_count=sections)
    except DocumentReadFailure:
        raise
    except Exception as exc:
        # Parser exceptions and document contents must not reach API or attempt logs.
        raise DocumentReadFailure("document.read_failed", "The source document cannot be read.") from exc
