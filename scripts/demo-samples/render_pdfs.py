"""Render the demo purchase orders to PDF with po-template.html and the installed Chrome (no extra libraries).

    uv run --project backend python scripts/demo-samples/render_pdfs.py                   # all 30
    uv run --project backend python scripts/demo-samples/render_pdfs.py --preview 24 30   # demo-samples/preview/

All 30 go to demo-samples/1-correct and demo-samples/2-with-errors, replacing every PDF there; each PDF's text is
then read back and compared with the order data.
"""

import html
import re
import subprocess
import sys
import zipfile
from pathlib import Path
from string import Template

from purchase_orders import (
    CUSTOMERS,
    ORDERS,
    SUPPLIER_ADDRESS,
    SUPPLIER_GSTIN,
    SUPPLIER_NAME,
    TAX_RATE,
    Order,
    date,
    describe,
    inr,
    pdf_path,
    qty,
    ship_to,
    totals,
)

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
TEMPLATE = Template((HERE / "po-template.html").read_text(encoding="utf-8"))
BROWSERS = (
    Path("C:/Program Files/Google/Chrome/Application/chrome.exe"),
    Path("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"),
)

ROW = """                <tr>
                    <td>{number}</td>
                    <td><div class="product">{description}</div><div class="details">{details}</div></td>
                    <td class="num">{quantity}<div class="unit">{unit}</div></td>
                    <td class="num">{price}</td>
                    <td class="num">{tax}%</td>
                    <td class="num">{amount}</td>
                </tr>"""


def e(text: str) -> str:
    return html.escape(text, quote=False)


def page(order: Order) -> str:
    customer = CUSTOMERS[order.customer]
    destination = ship_to(order)
    total = totals(order)
    rows = []
    for number, (line, amount) in enumerate(zip(order.lines, total.amounts, strict=True), start=1):
        description, unit, hsn, pack = describe(line)
        details = [f"Product Code: {line.code}"] if line.code else []
        details.append(f"HSN: {hsn} &nbsp;|&nbsp; Pack Size: {e(pack)}")
        rows.append(
            ROW.format(
                number=number,
                description=e(description),
                details="<br />".join(details),
                quantity=qty(line.qty),
                unit=e(unit),
                price=inr(line.price),
                tax=qty(TAX_RATE),
                amount=inr(amount),
            )
        )
    buyer = order.buyer_name or customer.name
    return TEMPLATE.substitute(
        po_number=e(order.po_number),
        po_date=date(order.po_date),
        delivery_date=date(order.delivery_date),
        buyer_name=e(buyer),
        buyer_address=e(customer.office),
        buyer_gstin=customer.gstin,
        supplier_name=e(SUPPLIER_NAME),
        supplier_address=e(SUPPLIER_ADDRESS),
        supplier_gstin=SUPPLIER_GSTIN,
        bill_to_name=e(buyer),
        bill_to_address=e(customer.office),
        ship_to_name=e(destination.location),
        ship_to_address=e(destination.text),
        item_rows="\n".join(rows),
        payment_terms=e(order.payment_terms),
        subtotal=inr(total.subtotal),
        discount_amount=inr(total.discount),
        tax_rate=f"{qty(TAX_RATE)}%",
        tax_amount=inr(total.tax),
        grand_total=inr(total.grand),
        delivery_instructions=e(order.delivery_instructions),
        notes=e(order.notes),
    )


def file_name(order: Order) -> str:
    return Path(pdf_path(order)).stem


def folder_for(order: Order) -> Path:
    return (ROOT / "demo-samples" / pdf_path(order)).parent


def render(order: Order, folder: Path, *, keep_html: bool = True) -> Path:
    browser = next((path for path in BROWSERS if path.exists()), None)
    if browser is None:
        raise SystemExit("Chrome or Edge is required to print the PDFs.")
    folder.mkdir(parents=True, exist_ok=True)
    source = folder / f"{file_name(order)}.html"
    target = source.with_suffix(".pdf")
    source.write_text(page(order), encoding="utf-8", newline="\n")
    subprocess.run(
        [str(browser), "--headless=new", "--disable-gpu", "--no-pdf-header-footer",
         f"--print-to-pdf={target}", source.as_uri()],
        check=True,
        capture_output=True,
    )
    if not keep_html:
        source.unlink()
    return target


def verify(order: Order, pdf: Path) -> list[str]:
    """The printed text must show the order's number, every line and the calculated totals."""
    from pypdf import PdfReader  # noqa: PLC0415

    reader = PdfReader(pdf)
    text = re.sub(r"\s+", " ", " ".join(page.extract_text() for page in reader.pages))
    total = totals(order)
    expected = [order.po_number, inr(total.subtotal), inr(total.tax), inr(total.grand)]
    expected += [inr(amount) for amount in total.amounts if amount is not None]
    expected += [line.code for line in order.lines if line.code]
    problems = [f"{pdf.name}: '{value}' not found" for value in expected if value not in text]
    if len(reader.pages) != 1:
        problems.append(f"{pdf.name}: {len(reader.pages)} pages")
    return problems


def write_download() -> None:
    """The app's "Download Sample PDFs" zip: the guide and both folders, rebuilt with every generation."""
    samples = ROOT / "demo-samples"
    target = ROOT / "frontend" / "public" / "demo" / "henkel-demo-purchase-orders.zip"
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.write(samples / "purchase-orders.md", "purchase-orders.md")
        for order in ORDERS:
            archive.write(samples / pdf_path(order), pdf_path(order))
    print(f"Rebuilt {target.relative_to(ROOT)}")


if __name__ == "__main__":
    if "--preview" in sys.argv:
        numbers = {int(value) for value in sys.argv[sys.argv.index("--preview") + 1 :]}
        for order in ORDERS:
            if order.number in numbers:
                print(render(order, ROOT / "demo-samples" / "preview"))
        raise SystemExit
    for folder in {folder_for(order) for order in ORDERS}:
        for old in folder.glob("*.pdf"):
            old.unlink()
    problems = []
    for order in ORDERS:
        pdf = render(order, folder_for(order), keep_html=False)
        problems += verify(order, pdf)
        print(pdf.relative_to(ROOT))
    if problems:
        raise SystemExit("\n".join(problems))
    print(f"All {len(ORDERS)} PDFs printed on one page and match the order data.")
    write_download()
