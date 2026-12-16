import paper from './assets/paper.jpg';
import pen from './assets/pen.jpg';
import notebook from './assets/notebook.jpg';
import marker from './assets/marker.jpg';
import stapler from './assets/stapler.jpg';
import clips from './assets/clips.jpg';

export const customer = 'Deccan Fastening Solutions';
export const softwareName = 'Our Purchase Order Automation Software';
export const po = 'PO-20261216-002';

export const items = [
    {
        name: 'A4 printing paper',
        image: paper,
        issue: 'Matched',
        code: 'OFF-PAPER-A4',
        qty: 20,
        unit: 'reams',
        price: 28000,
    },
    {
        name: 'Blue ballpoint pen',
        image: pen,
        issue: 'Price mismatch',
        code: 'OFF-PEN-BLUE',
        qty: 100,
        unit: 'pens',
        price: 1000,
    },
    {
        name: 'A5 ruled notebook',
        image: notebook,
        issue: 'Unit differs',
        code: 'OFF-NOTE-A5',
        qty: 2,
        unit: 'boxes',
        price: 60000,
    },
    {
        name: 'Black marker',
        image: marker,
        issue: 'Not full cartons',
        code: 'OFF-MARKER-BLK',
        qty: 25,
        unit: 'markers',
        price: 2500,
    },
    {
        name: 'Desktop stapler',
        image: stapler,
        issue: 'Tax mismatch',
        code: 'OFF-STAPLER',
        qty: 10,
        unit: 'staplers',
        price: 15000,
    },
    { name: 'Paper clips', image: clips, issue: 'Missing product code', code: '', qty: 10, unit: 'boxes', price: 3000 },
    {
        name: 'Coffee beans',
        image: null,
        issue: 'Not supplied',
        code: 'COFFEE-BEANS',
        qty: 5,
        unit: 'bags',
        price: 40000,
    },
];

// Voice cues are seconds into the product scene. Show the rule before proposing a change.
export const decisions = [
    {
        title: 'Check the price for 100 pens.',
        text: 'At 100 pens, the order qualifies for a 2% discount. Use the discounted price to bring the line total down to ₹980.',
        before: '₹10 per pen',
        standard: '₹9.80 per pen',
        after: '₹9.80 per pen',
        note: '2% discount · ₹1,000 becomes ₹980',
        action: 'Use our price',
        ruleAt: 4.5,
        proposeAt: 8.5,
        applyAt: 14.85,
    },
    {
        title: 'From boxes to pieces.',
        text: 'Priya orders by the box. Our catalog tracks individual notebooks. Each box holds ten, so the quantity and price must change together.',
        before: '2 boxes × ₹600',
        standard: '10 pieces per box',
        after: '20 pieces × ₹60',
        note: '1 box = 10 notebooks · Line total ₹1,200',
        action: 'Confirm conversion',
        ruleAt: 5.4,
        proposeAt: 15.25,
        applyAt: 20.8,
    },
    {
        title: 'Check the carton size.',
        text: 'We supply full cartons of ten. Choosing two cartons changes the order from 25 markers to 20, five fewer than Priya requested.',
        before: '25 markers',
        standard: '10 per carton',
        after: '20 markers',
        note: '2 cartons of 10 · 5 fewer markers',
        action: 'Round to full cartons',
        ruleAt: 3.3,
        proposeAt: 10.5,
        applyAt: 13.35,
    },
    {
        title: 'Verify the tax rate.',
        text: 'The purchase order lists 12% GST for the staplers. The reviewer checks the catalog and confirms the 18% rate.',
        before: '12% GST',
        standard: '18% GST',
        after: '18% GST',
        note: 'GST changes from ₹180 to ₹270',
        action: 'Use our tax rate',
        ruleAt: 5,
        proposeAt: 6.3,
        applyAt: 11,
    },
    {
        title: 'Find the missing product code.',
        text: 'The description is there, but the code is missing. Search for paper clips and link the matching box of 100.',
        before: 'No product code',
        standard: 'Code required',
        after: 'OFF-CLIPS-100',
        note: '10 boxes of 100 paper clips',
        action: 'Map to existing product',
        ruleAt: 3.5,
        proposeAt: 9.4,
        applyAt: 13.3,
    },
    {
        title: 'Coffee beans are outside the catalog.',
        text: 'We don’t supply coffee beans. Removing the five bags from the reviewed order keeps Priya’s original document intact.',
        before: '5 bags × ₹400',
        standard: 'Not in our catalog',
        after: 'Removed',
        note: '5 bags removed · 6 items remain',
        action: 'Remove line',
        ruleAt: 2.7,
        proposeAt: 4.8,
        applyAt: 6.95,
    },
];

// Prices are in paise. Every view derives its totals from the same review position.
export function orderAt(resolved: number) {
    const rows = items.slice(0, resolved === decisions.length ? -1 : items.length).map((line, i) => {
        const row = { ...line, tax: i === 4 && resolved < 4 ? 12 : 18 };
        if (i === 1 && resolved >= 1) row.price = 980;
        if (i === 2 && resolved >= 2) {
            row.qty *= 10;
            row.unit = 'pieces';
            row.price /= 10;
        }
        if (i === 3 && resolved >= 3) row.qty = 20;
        if (i === 5 && resolved >= 5) row.code = 'OFF-CLIPS-100';
        return row;
    });
    const subtotal = rows.reduce((sum, r) => sum + r.qty * r.price, 0);
    const tax = rows.reduce((sum, r) => sum + Math.round((r.qty * r.price * r.tax) / 100), 0);
    return { rows, subtotal, tax, total: subtotal + tax };
}
export const money = (paise: number) =>
    '₹' + (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const original = orderAt(0),
    reviewed = orderAt(decisions.length);

export const chapters = ['Problem', 'Receive', 'Extract', 'Validate', 'Review', 'Accept', 'Sync', 'Outcome'] as const;
export const scenes = [
    {
        chapter: 0,
        id: 'inbox',
        title: 'From messy purchase orders to structured sales orders.',
        text: 'Customers send PDFs, Word documents and Excel spreadsheets. Each order has its own layout.',
    },
    {
        chapter: 0,
        id: 'manual',
        title: 'Every order takes another round of typing.',
        text: 'Your team reads each line, checks quantities, prices and taxes, then enters it all into your ERP. Each entry is another chance for a mistake.',
    },
    {
        chapter: 0,
        id: 'software',
        title: 'Spend more time reviewing orders.',
        text: `${softwareName} captures the details so your team can check them before preparing a sales order for your ERP.`,
    },
    {
        chapter: 1,
        id: 'priya',
        title: 'Meet Priya Rao.',
        text: 'Priya works at Deccan Fastening Solutions. She’s emailed a purchase order for seven products for her Bengaluru office.',
    },
    {
        chapter: 1,
        id: 'receipt',
        title: 'Priya knows it arrived.',
        text: 'The software picks up the attachment, starts processing it and automatically confirms receipt by email.',
    },
    {
        chapter: 1,
        id: 'requests',
        title: 'One place for incoming orders.',
        text: 'Priya’s attachment appears in Requests. Your team can also upload documents here and track their progress.',
    },
    {
        chapter: 2,
        id: 'open',
        title: 'Ready for review.',
        text: 'Processing is complete. Open Priya’s request to check what the software captured.',
    },
    {
        chapter: 2,
        id: 'compare',
        title: 'Check the details side by side.',
        text: 'Compare the original document with the details extracted by AI, from the order number and addresses to product quantities, prices and taxes.',
    },
    {
        chapter: 2,
        id: 'customer',
        title: 'A match for Priya’s office.',
        text: 'The company and delivery address match our records. Your team can also create a new customer or delivery address here.',
    },
    {
        chapter: 3,
        id: 'checks',
        title: 'One match. Six decisions.',
        text: 'The software checks all seven products against our catalog, including prices, discounts, units, packing rules and taxes.',
    },
    {
        chapter: 3,
        id: 'differences',
        title: 'Priya sees the differences.',
        text: 'An automatic email explains the six discrepancies. Priya can reply with a corrected order while your team reviews the items.',
    },
    {
        chapter: 4,
        id: 'paper',
        title: 'Start with the printing paper.',
        text: 'All 20 reams match our records. The product, quantity, price and tax rate are correct, so this line stays unchanged.',
    },
    ...decisions.map((decision) => ({ ...decision, chapter: 4, id: 'decision' as const })),
    {
        chapter: 5,
        id: 'totals',
        title: 'What changed the total?',
        text: 'The pen discount, revised marker quantity, corrected tax and removal of coffee beans bring the order from ₹14,335.50 to ₹11,894.40.',
    },
    {
        chapter: 5,
        id: 'terms',
        title: 'Check Priya’s instructions.',
        text: 'Verify the requested delivery date, delivery instructions, payment terms and notes before accepting the order.',
    },
    {
        chapter: 5,
        id: 'approve',
        title: 'Accept the reviewed order.',
        text: 'Once your team accepts the order, Priya receives a confirmation with the revised quantities, prices and excluded item.',
    },
    {
        chapter: 6,
        id: 'accepted',
        title: 'Six verified products.',
        text: 'Each line has a product code, standard quantity, verified price and tax rate. The original request stays linked for reference.',
    },
    {
        chapter: 6,
        id: 'sync',
        title: 'Sync with your ERP.',
        text: 'The approved information is ready for sales order creation in your ERP, without entering the same details again.',
    },
    {
        chapter: 7,
        id: 'closing',
        title: 'From messy purchase orders to structured sales orders.',
        text: 'Less manual effort. Fewer errors. Faster order processing.',
    },
] as const;

export const chapterStart = (chapter: (typeof chapters)[number]) =>
    scenes.findIndex((s) => chapters[s.chapter] === chapter);
export const reviewStart = chapterStart('Review');
export const sceneIndex = (id: (typeof scenes)[number]['id']) => scenes.findIndex((s) => s.id === id);

// Scene boundaries in the final, gapless MP3. The last value includes the closing pause.
const cues = [
    0.0, 10.68, 25.52, 41.2, 50.83, 60.76, 72.91, 77.75, 96.22, 106.42, 122.0, 137.52, 149.43, 168.83, 196.25, 216.94,
    231.13, 246.91, 258.6, 276.46, 285.06, 301.35, 315.05, 323.81, 348.1,
];
export const starts = cues.slice(0, -1);
export const duration = cues[cues.length - 1];
export const sceneAt = (seconds: number) =>
    Math.max(
        0,
        starts.findLastIndex((start) => start <= seconds),
    );
export const sceneLength = (index: number) => cues[index + 1] - cues[index];
