"""Verify the one-page HTML exports and package the reviewed demo fixtures."""
import csv
import hashlib
import json
from datetime import date
from decimal import Decimal
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

import pdfplumber
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / 'output/pdf/henkel-demo-purchase-orders'
HTML = ROOT / 'output/demo-data/html'


def money(value):
    integer, fraction = f'{Decimal(str(value)):.2f}'.split('.')
    groups = [integer[-3:]]
    leading = integer[:-3]
    while leading:
        groups.insert(0, leading[-2:])
        leading = leading[:-2]
    return ','.join(groups) + '.' + fraction


def compact(value):
    return ''.join(str(value).split())


def verify(entry):
    po = entry['po']
    path = OUTPUT / entry['filename']
    reader = PdfReader(path)
    assert len(reader.pages) == 1, f'{path.name}: expected one page'
    page = reader.pages[0]
    assert abs(float(page.mediabox.width) - 595.28) < 1
    assert abs(float(page.mediabox.height) - 841.89) < 1
    printed = compact(page.extract_text())
    expected = [po['poNumber'], date.fromisoformat(po['poDate']).strftime('%d %b %Y'), po['currency'], date.fromisoformat(po['requestedDeliveryDate']).strftime('%d %b %Y'), po['deliveryInstructions'], po['paymentTerms'], po['notes']]
    for group in ['buyer', 'supplier', 'billTo', 'shipTo']:
        expected.extend(po[group].values())
    for item in po['items']:
        expected.extend([item['lineNumber'], item['productCode'], item['description'], item['hsnCode'], item['quantity'], item['uom'], item['packSize'], money(item['unitPrice']), f"{item['taxRate']}%", money(item['lineAmount'])])
        assert Decimal(str(item['quantity'])) > 0
        assert Decimal(str(item['quantity'])) * Decimal(str(item['unitPrice'])) == Decimal(str(item['lineAmount']))
    expected.extend(f'{value}%' if key == 'taxRate' else money(value) for key, value in po['totals'].items())
    missing = [value for value in expected if compact(value) not in printed]
    assert not missing, f'{path.name}: missing printed values {missing}'
    subtotal = sum(Decimal(str(item['lineAmount'])) for item in po['items'])
    tax = ((subtotal - Decimal(str(po['totals']['discountAmount']))) * Decimal(str(po['totals']['taxRate'])) / 100).quantize(Decimal('.01'))
    grand = subtotal - Decimal(str(po['totals']['discountAmount'])) + tax
    assert (subtotal, tax, grand) == tuple(Decimal(str(po['totals'][key])) for key in ['subtotal', 'taxAmount', 'grandTotal'])
    with pdfplumber.open(path) as document:
        page = document.pages[0]
        assert not [char for char in page.chars if char['text'].strip() and (char['x0'] < 0 or char['x1'] > page.width + .1 or char['top'] < 0 or char['bottom'] > page.height + .1)]
    return {'filename': path.name, 'pages': 1, 'pageFormat': 'A4 portrait', 'items': len(po['items']), 'printedValuesVerified': len(expected), 'textWithinPageBounds': True, 'arithmeticReconciles': True, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest()}


def main():
    proposal = json.loads((ROOT / 'output/demo-data/proposed-demo-orders.json').read_text(encoding='utf-8'))
    results = [verify(entry) for entry in proposal['orders']]
    report = {'pdfCount': 10, 'pageCount': 10, 'itemCount': 31, 'rendering': 'HTML/CSS exported through Chromium', 'aiExtractionVerified': False, 'visualInspection': 'Pending rendered-page review', 'layoutChecks': json.loads((HTML / 'layout-metrics.json').read_text()), 'files': results}
    (OUTPUT / 'validation-report.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    (OUTPUT / 'expected-extraction.json').write_text(json.dumps({entry['filename']: entry['po'] for entry in proposal['orders']}, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    references = {'assumptions': dict(proposal['assumptions']), 'catalog': proposal['catalog']}
    references['assumptions']['pdfCreation'] = 'Generated as single-page A4 portrait PDFs from the included HTML templates.'
    (OUTPUT / 'product-reference.json').write_text(json.dumps(references, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    (OUTPUT / 'README.txt').write_text('PURCHASE ORDER DEMO PACK\n\n10 single-page A4 portrait purchase orders for 10 fictional customers.\nSupplier: Henkel India Pvt. Ltd. | 31 line items in total.\n\nUpload an individual PDF through New Purchase Order in the application.\nThe HTML folder contains the corresponding print templates.\nexpected-extraction.json contains all exact expected form values.\norder-index.csv lists the customers and totals.\nvalidation-report.json records printed field and arithmetic checks.\n\nAll 22 header fields and 10 fields per item are populated.\nMultiline addresses, delivery instructions and notes are retained.\nActual application AI extraction has not been run.\n\nCustomer identities, GSTINs, prices, HSN codes and commercial terms are\nsynthetic fixtures. Supplier identity follows the supplied sample.\nIts GSTIN was completed with a calculated check character.\nThe uniform 18% tax rate is a demo assumption, not tax guidance.\nBONDERITE C-NE 750 uses an assumed 20 kg demo can.\nProduct sources are recorded in product-reference.json.\nThese files are for demonstration and testing, not commercial use.\n', encoding='utf-8')
    with (OUTPUT / 'order-index.csv').open('w', newline='', encoding='utf-8-sig') as stream:
        writer = csv.writer(stream)
        writer.writerow(['Filename', 'Customer', 'PO Number', 'PO Date', 'Delivery Date', 'Item Count', 'Currency', 'Grand Total'])
        for entry in proposal['orders']:
            po = entry['po']
            writer.writerow([entry['filename'], po['buyer']['name'], po['poNumber'], po['poDate'], po['requestedDeliveryDate'], len(po['items']), po['currency'], f"{po['totals']['grandTotal']:.2f}"])
    print(json.dumps({'pdfCount': 10, 'pageCount': 10, 'itemCount': 31, 'printedFieldChecks': 'Passed', 'pageSizeChecks': 'Passed', 'arithmeticChecks': 'Passed'}, indent=2))


if __name__ == '__main__':
    main()
