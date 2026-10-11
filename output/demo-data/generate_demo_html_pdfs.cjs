// Render the approved fixtures through a print-specific HTML template.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('C:/Users/16102/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');

const root = path.resolve(__dirname, '../..');
const output = path.join(root, 'output/pdf/henkel-demo-purchase-orders');
const htmlOutput = path.join(root, 'output/demo-data/html');
const proposal = JSON.parse(fs.readFileSync(path.join(__dirname, 'proposed-demo-orders.json'), 'utf8'));
const escape = value => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const money = value => Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const date = value => new Date(`${value}T12:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
const text = value => `<div class="multiline">${escape(value)}</div>`;

const css = `
@page { size: A4 portrait; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: Arial, sans-serif; color: #202a36; font-size: 9pt; line-height: 1.3; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.sheet { width: 210mm; min-height: 297mm; padding: 10mm; background: #fff; position: relative; }
.masthead { display: flex; justify-content: space-between; align-items: center; padding-bottom: 4mm; border-bottom: 2px solid #244d71; }
h1 { margin: 0; font-size: 24pt; line-height: 1.05; font-weight: 700; letter-spacing: -.5pt; color: #173850; }
.reference { text-align: right; }
.reference small, .label { color: #63717e; font-size: 8pt; }
.reference strong { display: block; font-size: 11pt; margin-top: 1mm; }
.metadata { display: grid; grid-template-columns: 1fr 1fr 1fr; padding: 3mm 0; border-bottom: 1px solid #d6dde3; }
.metadata strong { display: block; font-size: 9.5pt; margin-top: 1mm; font-weight: 500; }
.parties, .destinations { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; margin-top: 3mm; }
.block { min-width: 0; }
h2 { font-size: 8pt; font-weight: 700; letter-spacing: .6pt; text-transform: uppercase; margin: 0 0 2mm; color: #244d71; }
.name { font-weight: 700; font-size: 9.5pt; margin-bottom: 1mm; }
.multiline { white-space: pre-line; overflow-wrap: break-word; }
.gstin { margin-top: 2mm; font-size: 9pt; }
.destinations { padding-top: 3mm; border-top: 1px solid #d6dde3; }
.destinations .name { font-size: 9.5pt; }
.items { margin-top: 4mm; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
thead { background: #edf2f6; }
th { font-size: 8pt; font-weight: 700; color: #334b60; text-align: left; padding: 2.3mm 1.5mm; border-top: 1px solid #ccd7e0; border-bottom: 1px solid #ccd7e0; }
td { font-size: 8.5pt; vertical-align: top; padding: 2mm 1.5mm; border-bottom: 1px solid #dce3e8; }
td:first-child, th:first-child { padding-left: 0; }
td:last-child, th:last-child { padding-right: 0; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
.description { font-weight: 600; line-height: 1.3; }
.detail { font-size: 7.5pt; color: #566675; margin-top: .7mm; line-height: 1.3; }
.unit { display: block; font-size: 8pt; color: #566675; margin-top: 1mm; }
.financial { display: grid; grid-template-columns: 1fr 67mm; gap: 7mm; margin-top: 3mm; }
.financial .multiline { font-size: 9pt; }
.totals { padding: 0 0 0 4mm; border-left: 1px solid #d6dde3; }
.total-row { display: flex; justify-content: space-between; gap: 3mm; margin-bottom: 2mm; font-size: 9pt; }
.grand { border-top: 1px solid #aabcc9; margin-top: 3mm; padding-top: 2.5mm; font-weight: 700; color: #173850; }
.grand span:last-child { font-size: 13pt; line-height: 1.1; }
.closing { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; margin-top: 3mm; padding-top: 3mm; border-top: 1px solid #d6dde3; }
.delivery-title { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 2mm; }
.delivery-title h2 { margin: 0; }
.delivery-title span { font-size: 9pt; }
.delivery .multiline, .notes .multiline { font-size: 9pt; line-height: 1.35; }
.footer { position: absolute; left: 10mm; right: 10mm; bottom: 8mm; display: flex; justify-content: space-between; font-size: 7.5pt; color: #6b7783; padding-top: 2mm; border-top: 1px solid #d6dde3; }
section, tr { break-inside: avoid; }
@media screen { body { background: #e8edf1; } .sheet { margin: 20px auto; box-shadow: 0 3px 18px #20354520; } }
`;

function party(title, value, gstin = false) {
  return `<div class="block"><h2>${title}</h2><div class="name">${escape(value.name)}</div>${text(value.address)}${gstin ? `<div class="gstin"><span class="label">GSTIN</span> ${escape(value.gstin)}</div>` : ''}</div>`;
}

function template(po) {
  const rows = po.items.map(item => `<tr>
    <td>${item.lineNumber}</td>
    <td><div class="description">${escape(item.description)}</div><div class="detail">Product Code: ${escape(item.productCode)}</div><div class="detail">HSN: ${escape(item.hsnCode)} &nbsp; | &nbsp; Pack Size: ${escape(item.packSize)}</div></td>
    <td class="num">${item.quantity}<span class="unit">${escape(item.uom)}</span></td>
    <td class="num">${money(item.unitPrice)}</td><td class="num">${item.taxRate}%</td><td class="num">${money(item.lineAmount)}</td>
  </tr>`).join('');
  const total = (label, value, extra = '') => `<div class="total-row ${extra}"><span>${label}</span><span>${value}</span></div>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escape(po.poNumber)} | Purchase Order</title><style>${css}</style></head><body><main class="sheet">
    <header class="masthead"><h1>Purchase Order</h1><div class="reference"><small>PO NUMBER</small><strong>${escape(po.poNumber)}</strong></div></header>
    <section class="metadata"><div><div class="label">PO Date</div><strong>${date(po.poDate)}</strong></div><div><div class="label">Delivery Date</div><strong>${date(po.requestedDeliveryDate)}</strong></div><div><div class="label">Currency</div><strong>${escape(po.currency)}</strong></div></section>
    <section class="parties">${party('Customer', po.buyer, true)}${party('Supplier', po.supplier, true)}</section>
    <section class="destinations">${party('Bill To', po.billTo)}${party('Ship To', po.shipTo)}</section>
    <section class="items"><h2>Order Items</h2><table><colgroup><col style="width:5%"><col style="width:47%"><col style="width:11%"><col style="width:13%"><col style="width:6%"><col style="width:18%"></colgroup><thead><tr><th>No.</th><th>Product / Details</th><th class="num">Quantity</th><th class="num">Unit Price<br>(INR)</th><th class="num">Tax</th><th class="num">Amount<br>(INR)</th></tr></thead><tbody>${rows}</tbody></table></section>
    <section class="financial"><div><h2>Payment Terms</h2>${text(po.paymentTerms)}</div><div class="totals">${total('Subtotal', money(po.totals.subtotal))}${total('Discount Amount', money(po.totals.discountAmount))}${total('Tax Rate', `${po.totals.taxRate}%`)}${total('Tax Amount', money(po.totals.taxAmount))}${total('Grand Total', `₹${money(po.totals.grandTotal)}`, 'grand')}</div></section>
    <section class="closing"><div class="delivery"><h2>Delivery Instructions</h2>${text(po.deliveryInstructions)}</div>
    <div class="notes"><h2>Notes</h2>${text(po.notes)}</div></section>
    <footer class="footer"><span>${escape(po.poNumber)}</span><span>1 / 1</span></footer>
  </main></body></html>`;
}

async function main() {
  fs.mkdirSync(output, { recursive: true });
  fs.mkdirSync(htmlOutput, { recursive: true });
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const metrics = [];
  try {
    const page = await browser.newPage();
    await page.emulateMedia({ media: 'print' });
    for (const entry of proposal.orders) {
      const htmlPath = path.join(htmlOutput, entry.filename.replace('.pdf', '.html'));
      fs.writeFileSync(htmlPath, template(entry.po), 'utf8');
      await page.goto(pathToFileURL(htmlPath).href);
      await page.evaluate(() => document.fonts.ready);
      const metric = await page.evaluate(() => {
        const sheet = document.querySelector('.sheet').getBoundingClientRect();
        const notes = document.querySelector('.closing').getBoundingClientRect();
        const footer = document.querySelector('.footer').getBoundingClientRect();
        const overflow = [...document.querySelectorAll('.block, td, th, .multiline')].filter(element => element.scrollWidth > element.clientWidth + 1).length;
        return { sheetHeight: sheet.height, contentBottom: notes.bottom, footerTop: footer.top, overflow };
      });
      if (metric.contentBottom >= metric.footerTop - 8 || metric.overflow) throw new Error(`${entry.filename}: content does not fit ${JSON.stringify(metric)}`);
      await page.pdf({ path: path.join(output, entry.filename), format: 'A4', printBackground: true, preferCSSPageSize: true, displayHeaderFooter: false });
      metrics.push({ filename: entry.filename, ...metric });
      console.log(`${entry.filename}: exported A4`);
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(htmlOutput, 'layout-metrics.json'), JSON.stringify(metrics, null, 2) + '\n');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
