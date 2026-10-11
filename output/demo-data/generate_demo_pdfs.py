"""Generate and verify the approved, reusable purchase order demo documents."""

import csv
import hashlib
import json
from datetime import date
from decimal import Decimal
from pathlib import Path
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZipFile

import pdfplumber
from pypdf import PdfReader
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'output/demo-data/proposed-demo-orders.json'
OUTPUT = ROOT / 'output/pdf/henkel-demo-purchase-orders'
ARCHIVE = ROOT / 'output/pdf/henkel-demo-purchase-orders.zip'
PAGE_WIDTH, PAGE_HEIGHT = landscape(A4)
MARGIN = 28
WIDTH = PAGE_WIDTH - MARGIN * 2
NAVY = colors.HexColor('#172B4D')
BLUE = colors.HexColor('#145DBF')
MUTED = colors.HexColor('#53657C')
LINE = colors.HexColor('#DCE3EC')
PALE = colors.HexColor('#F4F7FB')

pdfmetrics.registerFont(TTFont('POArial', 'C:/Windows/Fonts/arial.ttf'))
pdfmetrics.registerFont(TTFont('POArialBold', 'C:/Windows/Fonts/arialbd.ttf'))
pdfmetrics.registerFontFamily('POArial', normal='POArial', bold='POArialBold')

STYLES = {
    'title': ParagraphStyle('title', fontName='POArialBold', fontSize=24, leading=29, textColor=NAVY),
    'heading': ParagraphStyle('heading', fontName='POArialBold', fontSize=12, leading=16, textColor=BLUE, spaceBefore=10, spaceAfter=8),
    'label': ParagraphStyle('label', fontName='POArial', fontSize=10, leading=13, textColor=MUTED),
    'body': ParagraphStyle('body', fontName='POArial', fontSize=10.5, leading=14, textColor=NAVY),
    'table': ParagraphStyle('table', fontName='POArial', fontSize=10, leading=13, textColor=NAVY),
    'tableRight': ParagraphStyle('tableRight', fontName='POArial', fontSize=10, leading=13, textColor=NAVY, alignment=TA_RIGHT),
    'tableHead': ParagraphStyle('tableHead', fontName='POArialBold', fontSize=10, leading=13, textColor=colors.white),
    'tableHeadRight': ParagraphStyle('tableHeadRight', fontName='POArialBold', fontSize=10, leading=13, textColor=colors.white, alignment=TA_RIGHT),
    'total': ParagraphStyle('total', fontName='POArialBold', fontSize=15, leading=20, textColor=NAVY, alignment=TA_RIGHT),
}


def para(text, style='body'):
    return Paragraph(escape(str(text)).replace('\n', '<br/>'), STYLES[style])


def field(label, value):
    return [para(label, 'label'), para(value), Spacer(1, 5)]


def money(value):
    integer, fraction = f'{Decimal(str(value)):.2f}'.split('.')
    if len(integer) > 3:
        leading, last = integer[:-3], integer[-3:]
        groups = []
        while leading:
            groups.insert(0, leading[-2:])
            leading = leading[:-2]
        integer = ','.join(groups + [last])
    return integer + '.' + fraction


def quantity(value):
    return format(Decimal(str(value)), 'f').rstrip('0').rstrip('.') if '.' in str(value) else str(value)


def readable_date(value):
    return date.fromisoformat(value).strftime('%d %B %Y')


def heading(text):
    return para(text, 'heading')


def columns(left, right):
    half = (WIDTH - 24) / 2
    table = Table([[left, '', right]], colWidths=[half, 24, half])
    table.setStyle(TableStyle([
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('LEFTPADDING', (0, 0), (-1, -1), 0),
        ('RIGHTPADDING', (0, 0), (-1, -1), 0),
        ('TOPPADDING', (0, 0), (-1, -1), 0),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 0),
    ]))
    return table


def parties(po):
    left = field('Customer Name', po['buyer']['name'])
    left += field('Customer GSTIN', po['buyer']['gstin'])
    left += field('Customer Address', po['buyer']['address'])
    right = field('Supplier Name', po['supplier']['name'])
    right += field('Supplier GSTIN', po['supplier']['gstin'])
    right += field('Supplier Address', po['supplier']['address'])
    return columns(left, right)


def destinations(po):
    left = field('Billing Name', po['billTo']['name']) + field('Billing Address', po['billTo']['address'])
    right = field('Shipping Name', po['shipTo']['name']) + field('Shipping Address', po['shipTo']['address'])
    return columns(left, right)


def item_table(po):
    labels = ['Item\nNo.', 'Product Code', 'Product Description', 'HSN Code', 'Quantity', 'Unit of\nMeasure', 'Pack Size', 'Unit Price\n(INR)', 'Tax Rate\n(%)', 'Line Amount\n(INR)']
    widths = [38, 116, WIDTH - 591, 58, 58, 72, 66, 70, 43, 70]
    numeric = {0, 4, 7, 8, 9}
    data = [[para(label, 'tableHeadRight' if index in numeric else 'tableHead') for index, label in enumerate(labels)]]
    for item in po['items']:
        values = [item['lineNumber'], item['productCode'], item['description'], item['hsnCode'], quantity(item['quantity']), item['uom'], item['packSize'], money(item['unitPrice']), quantity(item['taxRate']), money(item['lineAmount'])]
        data.append([para(value, 'tableRight' if index in numeric else 'table') for index, value in enumerate(values)])
    table = Table(data, colWidths=widths, repeatRows=1, hAlign='LEFT')
    table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), NAVY),
        ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, PALE]),
        ('LINEBELOW', (0, 0), (-1, -1), 0.5, LINE),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('LEFTPADDING', (0, 0), (-1, -1), 6),
        ('RIGHTPADDING', (0, 0), (-1, -1), 6),
        ('TOPPADDING', (0, 0), (-1, -1), 9),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 9),
    ]))
    return table


def totals(po):
    amounts = po['totals']
    rows = [
        ['Subtotal', money(amounts['subtotal'])],
        ['Discount Amount', money(amounts['discountAmount'])],
        ['Tax Rate (%)', quantity(amounts['taxRate'])],
        ['Tax Amount', money(amounts['taxAmount'])],
        ['Grand Total', '\u20b9' + money(amounts['grandTotal'])],
    ]
    table = Table([[para(label), para(value, 'total' if i == 4 else 'tableRight')] for i, (label, value) in enumerate(rows)], colWidths=[145, 150])
    table.setStyle(TableStyle([
        ('BACKGROUND', (0, 4), (-1, 4), PALE),
        ('LINEABOVE', (0, 4), (-1, 4), 0.8, LINE),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('LEFTPADDING', (0, 0), (-1, -1), 9),
        ('RIGHTPADDING', (0, 0), (-1, -1), 9),
        ('TOPPADDING', (0, 0), (-1, -1), 8),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 8),
    ]))
    return table


def footer(canvas, doc, po):
    canvas.saveState()
    canvas.setStrokeColor(LINE)
    canvas.setLineWidth(0.6)
    canvas.line(MARGIN, 23, PAGE_WIDTH - MARGIN, 23)
    canvas.setFont('POArial', 9)
    canvas.setFillColor(MUTED)
    canvas.drawString(MARGIN, 11, po['poNumber'])
    canvas.drawRightString(PAGE_WIDTH - MARGIN, 11, f'Page {doc.page} of 2')
    canvas.restoreState()


def build_pdf(entry):
    po = entry['po']
    doc = SimpleDocTemplate(str(OUTPUT / entry['filename']), pagesize=landscape(A4), leftMargin=MARGIN, rightMargin=MARGIN, topMargin=25, bottomMargin=34, title=po['poNumber'] + ' - Purchase Order', author=po['buyer']['name'], subject='Synthetic purchase order fixture for demonstration and testing', pageCompression=1)
    story = [para('PURCHASE ORDER', 'title'), Spacer(1, 10)]
    details = Table([[field('PO Number', po['poNumber']), field('PO Date', readable_date(po['poDate'])), field('Currency', po['currency'])]], colWidths=[WIDTH * .45, WIDTH * .35, WIDTH * .20])
    details.setStyle(TableStyle([('VALIGN', (0, 0), (-1, -1), 'TOP'), ('LEFTPADDING', (0, 0), (-1, -1), 0), ('TOPPADDING', (0, 0), (-1, -1), 0), ('BOTTOMPADDING', (0, 0), (-1, -1), 0)]))
    story += [details, heading('Customer & Supplier'), parties(po), heading('Billing & Shipping'), destinations(po), heading('Delivery'), *field('Delivery Date', readable_date(po['requestedDeliveryDate'])), *field('Delivery Instructions', po['deliveryInstructions']), PageBreak()]
    story += [para('PURCHASE ORDER', 'title'), Spacer(1, 5), para(po['poNumber']), heading('Items & Totals'), item_table(po), Spacer(1, 12)]
    payment = [heading('Payment Terms'), para(po['paymentTerms']), heading('Notes'), para(po['notes'])]
    summary = Table([[payment, '', [heading('Order Totals (INR)'), totals(po)]]], colWidths=[WIDTH - 319, 24, 295])
    summary.setStyle(TableStyle([('VALIGN', (0, 0), (-1, -1), 'TOP'), ('LEFTPADDING', (0, 0), (-1, -1), 0), ('RIGHTPADDING', (0, 0), (-1, -1), 0), ('TOPPADDING', (0, 0), (-1, -1), 0), ('BOTTOMPADDING', (0, 0), (-1, -1), 0)]))
    story += [summary]
    doc.build(story, onFirstPage=lambda canvas, document: footer(canvas, document, po), onLaterPages=lambda canvas, document: footer(canvas, document, po))


def compact(text):
    return ''.join(text.split())


def verify(entry):
    po = entry['po']
    path = OUTPUT / entry['filename']
    reader = PdfReader(path)
    if len(reader.pages) != 2:
        raise ValueError(f'{path.name}: expected two pages, got {len(reader.pages)}')
    text = '\n'.join(page.extract_text() for page in reader.pages)
    expected = [po['poNumber'], readable_date(po['poDate']), po['currency'], readable_date(po['requestedDeliveryDate']), po['deliveryInstructions'], po['paymentTerms'], po['notes']]
    for group in ['buyer', 'supplier', 'billTo', 'shipTo']:
        expected.extend(po[group].values())
    for item in po['items']:
        expected.extend([str(item['lineNumber']), item['productCode'], item['description'], item['hsnCode'], quantity(item['quantity']), item['uom'], item['packSize'], money(item['unitPrice']), quantity(item['taxRate']), money(item['lineAmount'])])
    for key, value in po['totals'].items():
        expected.append(quantity(value) if key == 'taxRate' else money(value))
    missing = [value for value in expected if compact(value) not in compact(text)]
    if missing:
        raise ValueError(f'{path.name}: missing printed values {missing}')
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages:
            outside = [char for char in page.chars if char.get('text', '').strip() and (char['x0'] < 0 or char['x1'] > page.width + .1 or char['top'] < 0 or char['bottom'] > page.height + .1)]
            if outside:
                raise ValueError(f'{path.name}: text outside page bounds')
    subtotal = sum(Decimal(str(item['lineAmount'])) for item in po['items'])
    for item in po['items']:
        if Decimal(str(item['quantity'])) <= 0 or Decimal(str(item['quantity'])) * Decimal(str(item['unitPrice'])) != Decimal(str(item['lineAmount'])):
            raise ValueError(f'{path.name}: invalid item arithmetic')
    tax = ((subtotal - Decimal(str(po['totals']['discountAmount']))) * Decimal('0.18')).quantize(Decimal('.01'))
    grand = subtotal - Decimal(str(po['totals']['discountAmount'])) + tax
    if (subtotal, tax, grand) != tuple(Decimal(str(po['totals'][key])) for key in ['subtotal', 'taxAmount', 'grandTotal']):
        raise ValueError(f'{path.name}: totals do not reconcile')
    return {'filename': path.name, 'pages': len(reader.pages), 'items': len(po['items']), 'printedValuesVerified': len(expected), 'textWithinPageBounds': True, 'arithmeticReconciles': True, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest()}


def main():
    proposal = json.loads(SOURCE.read_text(encoding='utf-8'))
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for entry in proposal['orders']:
        build_pdf(entry)
    results = [verify(entry) for entry in proposal['orders']]
    manifest = {entry['filename']: entry['po'] for entry in proposal['orders']}
    (OUTPUT / 'expected-extraction.json').write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    (OUTPUT / 'product-reference.json').write_text(json.dumps({'assumptions': proposal['assumptions'], 'catalog': proposal['catalog']}, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    report = {'pdfCount': len(results), 'pageCount': sum(result['pages'] for result in results), 'itemCount': sum(result['items'] for result in results), 'aiExtractionVerified': False, 'visualInspection': 'Pending rendered-page review', 'files': results}
    (OUTPUT / 'validation-report.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    (OUTPUT / 'README.txt').write_text('PURCHASE ORDER DEMO PACK\n\n10 purchase orders, 10 fictional customers, 31 line items.\nSupplier: Henkel India Pvt. Ltd.\n\nUpload any individual PDF through New Purchase Order in the application.\nDo not upload the ZIP, JSON, CSV, or README as purchase orders.\n\nEach PDF contains all 22 header fields and all 10 fields per item.\nexpected-extraction.json contains the exact expected fields keyed by PDF filename.\norder-index.csv lists the customers and order totals.\n\nCustomer identities, GSTINs, prices, HSN codes, and commercial terms are\nsynthetic fixtures. Supplier identity follows the supplied sample.\nThe sample supplier GSTIN was completed with a check character.\nThe uniform 18% tax rate is a demo assumption, not tax guidance.\nBONDERITE C-NE 750 uses an assumed 20 kg demo can.\nProduct sources and assumptions are recorded in product-reference.json.\nThese documents are for demonstration and testing, not commercial use.\n\nPrinted fields and decimal arithmetic have been verified.\nActual application AI extraction has not been run.\n', encoding='utf-8')
    with (OUTPUT / 'order-index.csv').open('w', newline='', encoding='utf-8-sig') as stream:
        writer = csv.writer(stream)
        writer.writerow(['Filename', 'Customer', 'PO Number', 'PO Date', 'Delivery Date', 'Item Count', 'Currency', 'Grand Total'])
        for entry in proposal['orders']:
            po = entry['po']
            writer.writerow([entry['filename'], po['buyer']['name'], po['poNumber'], po['poDate'], po['requestedDeliveryDate'], len(po['items']), po['currency'], f"{po['totals']['grandTotal']:.2f}"])
    with ZipFile(ARCHIVE, 'w', compression=ZIP_DEFLATED) as archive:
        for path in sorted(OUTPUT.iterdir()):
            if path.is_file():
                archive.write(path, arcname=path.name)
    print(json.dumps(report, indent=2))
    print(f'Archive: {ARCHIVE}')


if __name__ == '__main__':
    main()
