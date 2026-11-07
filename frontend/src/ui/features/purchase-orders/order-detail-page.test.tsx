import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrderDetails } from '@/infra/api/po-automation/contracts/orders';
import { getOrder } from '@/infra/api/po-automation/orders';
import { getRequest } from '@/infra/api/po-automation/requests';
import type { RequestDetails } from '@/infra/api/po-automation/contracts/requests';
import translations from '../../../../public/locales/en/common.json';
import PurchaseOrderDetailPage from './pages/purchase-order-detail-page';

vi.mock('@/infra/api/po-automation/orders', () => ({ getOrder: vi.fn() }));
vi.mock('@/infra/api/po-automation/requests', () => ({ getRequest: vi.fn() }));
vi.mock('react-pdf', () => ({
    pdfjs: { GlobalWorkerOptions: {} },
    Document: ({ file, children }: { file: string; children: React.ReactNode }) => (
        <div data-testid="pdf-document" data-url={file}>
            {children}
        </div>
    ),
    Page: () => <div>PDF page</div>,
}));

const testI18n = i18next.createInstance();
beforeAll(async () => {
    await testI18n.init({
        lng: 'en',
        fallbackLng: 'en',
        defaultNS: 'common',
        resources: { en: { common: translations } },
        interpolation: { escapeValue: false },
    });
});

function fixture(changes: Partial<OrderDetails> = {}): OrderDetails {
    return {
        contactSubmission: null,
        productImages: {},
        id: 35,
        sourceRequestId: 11,
        sourceRequestReference: 'REQ-7K9M2X8P4Q6D',
        po: {
            poNumber: 'VRB-PO-1047',
            poDate: '2026-10-07',
            currency: 'INR',
            buyer: { name: 'Velvet Roots Beauty', gstin: '27AABCV1234Z1Z5', address: 'Buyer industrial estate' },
            supplier: { name: 'Chromatica Labs', gstin: '27AACCC7654Q1Z2', address: 'Supplier Lane' },
            billTo: { name: 'Velvet Roots Billing', address: 'Bandra West, Mumbai' },
            shipTo: { name: 'Warehouse Two', address: 'Peenya, Bengaluru' },
            items: [
                {
                    lineNumber: 1,
                    productCode: 'HC-1N',
                    description: 'Hair Color Cream',
                    hsnCode: '330590',
                    quantity: '25.000',
                    uom: 'pieces',
                    packSize: '100 ml',
                    unitPrice: '245.1234',
                    taxRate: '18.0000',
                    lineAmount: '6128.09',
                },
                {
                    lineNumber: 2,
                    productCode: 'DEV-20',
                    description: 'Hair Developer',
                    hsnCode: null,
                    quantity: '5.000',
                    uom: null,
                    packSize: '1 L',
                    unitPrice: '300.0000',
                    taxRate: null,
                    lineAmount: '1500.00',
                },
            ],
            totals: {
                subtotal: '7628.09',
                discountAmount: '100.00',
                taxRate: '18.0000',
                taxAmount: '1373.06',
                grandTotal: '8901.15',
            },
            requestedDeliveryDate: '2026-10-15',
            paymentTerms: 'Net 30 days',
            deliveryInstructions: 'Deliver to loading bay',
            notes: 'Call before arrival',
        },
        acceptedAt: '2026-10-09T11:42:00+00:00',
        createdAt: '2026-10-09T11:42:00+00:00',
        updatedAt: '2026-10-09T11:42:00+00:00',
        resolutions: [],
        customer: null,
        shipToAddress: null,
        deliveryPlan: null,
        ...changes,
    };
}

it('retains contact details on the accepted order and includes them in Collapse All', async () => {
    const user = userEvent.setup();
    vi.mocked(getOrder).mockResolvedValue(
        fixture({
            contactSubmission: {
                firstName: 'Priya',
                lastName: 'Nair',
                email: 'priya@example.com',
                phone: '+91 9876543210',
                companyName: 'Contact Company',
                message: 'Call before delivery.',
                submittedAt: '2026-10-15T12:00:00Z',
            },
        }),
    );
    renderDetail();
    const section = await screen.findByRole('region', { name: 'Contact Details' });
    expect(within(section).getByText('Contact Company')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Collapse All' }));
    expect(screen.getByRole('button', { name: 'Contact Details' })).toHaveAttribute('aria-expanded', 'false');
    await user.click(screen.getByRole('button', { name: 'Expand All' }));
    expect(screen.getByRole('button', { name: 'Contact Details' })).toHaveAttribute('aria-expanded', 'true');
});

function renderDetail(route = '/purchase-orders/35') {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    return render(
        <I18nextProvider i18n={testI18n}>
            <QueryClientProvider client={client}>
                <MemoryRouter initialEntries={[route]}>
                    <Routes>
                        <Route path="/purchase-orders/:orderId" element={<PurchaseOrderDetailPage />} />
                        <Route path="/purchase-orders" element={<p>Order list reached</p>} />
                        <Route path="/requests/:requestId" element={<p>Source Request reached</p>} />
                    </Routes>
                </MemoryRouter>
            </QueryClientProvider>
        </I18nextProvider>,
    );
}

beforeEach(() => {
    localStorage.clear();
    vi.mocked(getOrder).mockResolvedValue(fixture());
    vi.mocked(getRequest).mockResolvedValue({
        id: 11,
        reference: 'REQ-7K9M2X8P4Q6D',
        document: { originalFilename: 'Original purchase order.pdf', mimeType: 'application/pdf' },
        po: { ...fixture().po, buyer: { ...fixture().po.buyer, name: 'Different draft buyer' } },
    } as RequestDetails);
});
afterEach(() => vi.clearAllMocks());

describe('accepted Purchase Order detail', () => {
    it('loads the exact server ID and displays all sections and confirmed data', async () => {
        renderDetail();
        expect(await screen.findByRole('heading', { name: 'Velvet Roots Beauty' })).toBeInTheDocument();
        expect(getOrder).toHaveBeenCalledWith(35);
        expect(screen.getByRole('button', { name: 'Export to Excel' })).toBeInTheDocument();
        expect(screen.getAllByText('VRB-PO-1047', { exact: false }).length).toBeGreaterThan(0);
        expect(screen.getByText('Chromatica Labs')).toBeInTheDocument();
        expect(screen.getByText('Buyer industrial estate')).toBeInTheDocument();
        expect(screen.getByText('Supplier Lane')).toBeInTheDocument();
        expect(screen.getByText('Velvet Roots Billing')).toBeInTheDocument();
        expect(screen.getByText('Warehouse Two')).toBeInTheDocument();
        expect(screen.getByText('Hair Color Cream')).toBeInTheDocument();
        expect(screen.getByText('Hair Developer')).toBeInTheDocument();
        expect(screen.getByText('25 pieces')).toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'Details for line 1' })).not.toBeInTheDocument();
        expect(screen.getByText('Net 30 days')).toBeInTheDocument();
        expect(screen.getByText('Deliver to loading bay')).toBeInTheDocument();
        expect(screen.getByText('Call before arrival')).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Items & Totals' })).toBeInTheDocument();
        expect(screen.getAllByText(/8,901\.15/).length).toBeGreaterThan(0);
        expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual([
            'Order Details',
            'Customer & Supplier',
            'Billing & Shipping',
            'Items & Totals',
            'Delivery plan',
            'Delivery & Terms',
        ]);
        const terms = within(screen.getByRole('region', { name: 'Delivery & Terms' }));
        expect(terms.getByText('Delivery Date')).toBeInTheDocument();
        expect(terms.getByText('Deliver to loading bay')).toBeInTheDocument();
        expect(terms.getByText('Net 30 days')).toBeInTheDocument();
        expect(terms.getByText('Call before arrival')).toBeInTheDocument();
        expect(
            within(screen.getByRole('region', { name: 'Billing & Shipping' })).queryByText('Delivery Date'),
        ).not.toBeInTheDocument();
        expect(screen.getByText('Accepted')).toBeInTheDocument();
    });

    it('offers only supported source actions, with the actual accepted Request ID', async () => {
        const user = userEvent.setup();
        renderDetail();
        await screen.findByText('Chromatica Labs');
        const original = screen.getByRole('link', { name: 'Open PDF in a new tab' });
        expect(original.getAttribute('href')).toMatch(/\/api\/v1\/requests\/REQ-7K9M2X8P4Q6D\/document$/);
        expect(original).toHaveAttribute('target', '_blank');
        expect(original).toHaveAttribute('rel', 'noopener noreferrer');
        expect(screen.queryByRole('button', { name: 'Download PO' })).not.toBeInTheDocument();
        expect(screen.queryByText('Order Timeline')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'View Request' })).toHaveAttribute(
            'href',
            '/requests/REQ-7K9M2X8P4Q6D',
        );
        expect(screen.queryByText('Request #11')).not.toBeInTheDocument();
        await user.click(screen.getByRole('link', { name: 'View Request' }));
        expect(screen.getByText('Source Request reached')).toBeInTheDocument();
    });

    it('displays missing nullable fields without inventing a currency or status history', async () => {
        const base = fixture();
        vi.mocked(getOrder).mockResolvedValue(
            fixture({
                po: {
                    ...base.po,
                    currency: 'INR',
                    buyer: { ...base.po.buyer, gstin: null, address: null },
                    totals: { subtotal: null, discountAmount: null, taxRate: null, taxAmount: null, grandTotal: null },
                    requestedDeliveryDate: null,
                    notes: null,
                    items: [{ ...base.po.items[0], unitPrice: null, lineAmount: null, taxRate: null }],
                },
            }),
        );
        renderDetail();
        const totals = await screen.findByRole('heading', { name: 'Items & Totals' });
        const card = totals.closest('.po-review-section');
        expect(card).not.toBeNull();
        expect(within(card as HTMLElement).getAllByText('Not provided').length).toBeGreaterThanOrEqual(5);
        expect(screen.queryByText(/₹/)).not.toBeInTheDocument();
        expect(screen.queryByText('Currency')).not.toBeInTheDocument();
    });

    it('loads PDF only after the separate filename is clicked and preserves disclosures and scroll on close', async () => {
        const user = userEvent.setup();
        const { container } = renderDetail();
        const file = await screen.findByRole('button', { name: 'Original purchase order.pdf' });
        expect(getRequest).toHaveBeenCalledWith('REQ-7K9M2X8P4Q6D');
        expect(screen.queryByText('Different draft buyer')).not.toBeInTheDocument();
        expect(screen.queryByTestId('pdf-document')).not.toBeInTheDocument();
        const toolbar = container.querySelector('.po-review-editor-heading')!;
        expect(within(toolbar as HTMLElement).queryByRole('button', { name: /\.pdf$/ })).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Customer & Supplier' }));
        const scroll = container.querySelector('.po-review-editor-scroll')!;
        scroll.scrollTop = 123;
        await user.click(file);
        expect(await screen.findByTestId('pdf-document')).toHaveAttribute(
            'data-url',
            expect.stringMatching(/\/requests\/REQ-7K9M2X8P4Q6D\/document$/),
        );
        expect(container.querySelector('.po-review-workspace-card')).toHaveAttribute('data-document-side', 'end');
        expect(
            within(screen.getByRole('region', { name: 'Original Document' })).queryByRole('heading'),
        ).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Close PDF preview' }));
        expect(screen.queryByTestId('pdf-document')).not.toBeInTheDocument();
        expect(container.querySelector('.po-review-editor-scroll')).toBe(scroll);
        expect(scroll.scrollTop).toBe(123);
        expect(screen.getByRole('button', { name: 'Customer & Supplier' })).toHaveAttribute('aria-expanded', 'false');
    });

    it('expands line details in place and toggles all five sections with one control', async () => {
        const user = userEvent.setup();
        renderDetail();
        await screen.findByText('Chromatica Labs');
        await user.click(screen.getByRole('button', { name: 'Show details for line 1' }));
        const details = screen.getByRole('region', { name: 'Details for line 1' });
        expect(within(details).getByText('330590')).toBeInTheDocument();
        expect(within(details).getByText('100 ml')).toBeInTheDocument();
        expect(within(details).getByText('₹245.1234')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Collapse All' }));
        expect(screen.getByRole('button', { name: 'Order Details' })).toHaveAttribute('aria-expanded', 'false');
        await user.click(screen.getByRole('button', { name: 'Expand All' }));
        expect(screen.getByRole('button', { name: 'Order Details' })).toHaveAttribute('aria-expanded', 'true');
        expect(screen.queryByRole('button', { name: 'Save Changes' })).not.toBeInTheDocument();
    });

    it('expands a line when anywhere on its row is clicked', async () => {
        const user = userEvent.setup();
        renderDetail();
        await user.click(await screen.findByText('Hair Color Cream'));

        const details = screen.getByRole('region', { name: 'Details for line 1' });
        expect(within(details).getByText('330590')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Hide details for line 1' })).toHaveAttribute(
            'aria-expanded',
            'true',
        );
    });

    it('opens the PDF at maximum width while allowing adjustments without changing Request review preferences', async () => {
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200);
        localStorage.setItem('po.review.pdfRatio', '0.6');
        const user = userEvent.setup();
        const first = renderDetail();
        await user.click(await screen.findByRole('button', { name: 'Original purchase order.pdf' }));
        const grip = await screen.findByRole('separator');
        expect(grip).toHaveAttribute('aria-valuenow', grip.getAttribute('aria-valuemax'));
        expect(first.container.querySelector('.po-review-workspace-card')).toHaveStyle('--review-pdf-width: 708px');
        fireEvent.keyDown(grip, { key: 'ArrowRight' });
        const saved = localStorage.getItem('po.order.pdfRatio');
        expect(Number(saved)).toBeGreaterThan(0.4);
        expect(localStorage.getItem('po.review.pdfRatio')).toBe('0.6');
        first.unmount();
        renderDetail();
        expect(screen.queryByTestId('pdf-document')).not.toBeInTheDocument();
        await user.click(await screen.findByRole('button', { name: 'Original purchase order.pdf' }));
        const reopened = screen.getByRole('separator');
        expect(reopened).toHaveAttribute('aria-valuenow', reopened.getAttribute('aria-valuemax'));
        vi.restoreAllMocks();
    });

    it('keeps confirmed fields available when source metadata fails and supports retry', async () => {
        vi.mocked(getRequest).mockRejectedValueOnce(new Error('offline'));
        const user = userEvent.setup();
        renderDetail();
        expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load document details.');
        expect(screen.getByText('Chromatica Labs')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Try Again' }));
        expect(await screen.findByRole('button', { name: 'Original purchase order.pdf' })).toBeInTheDocument();
    });

    it.each(['/purchase-orders/not-a-number', '/purchase-orders/0', '/purchase-orders/-2'])(
        'rejects invalid ID %s without API calls',
        async (route) => {
            renderDetail(route);
            expect(screen.getByRole('alert')).toHaveTextContent('This Purchase Order ID is invalid.');
            expect(getOrder).not.toHaveBeenCalled();
        },
    );

    it('shows loading and a recoverable request error', async () => {
        const user = userEvent.setup();
        vi.mocked(getOrder).mockImplementation(() => new Promise<OrderDetails>(() => undefined));
        const result = renderDetail();
        expect(screen.getByText('Loading purchase order details…')).toBeInTheDocument();
        result.unmount();

        vi.mocked(getOrder).mockRejectedValue(new Error('offline'));
        renderDetail();
        expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load information');
        vi.mocked(getOrder).mockResolvedValue(fixture());
        await user.click(screen.getByRole('button', { name: 'Try again' }));
        await waitFor(() => expect(screen.getByText('Chromatica Labs')).toBeInTheDocument());
    });

    it('lists the review resolutions that shaped the order, oldest first', async () => {
        vi.mocked(getOrder).mockResolvedValue(
            fixture({
                resolutions: [
                    {
                        id: 3,
                        lineNumber: 2,
                        issue: 'NOT_SUPPLIED',
                        action: 'MAP_PRODUCT',
                        field: 'product_code',
                        oldValue: 'DEV-20',
                        newValue: 'DEV-20L',
                        note: 'Customer still uses the old code',
                        createdAt: '2026-10-09T11:30:00+00:00',
                    },
                    {
                        id: 4,
                        lineNumber: 1,
                        issue: 'NOT_FULL_SHIPPERS',
                        action: 'KEEP_AS_ORDERED',
                        field: 'quantity',
                        oldValue: '25',
                        newValue: '25',
                        note: null,
                        createdAt: '2026-10-09T11:42:00+00:00',
                    },
                ],
            }),
        );
        renderDetail();

        const heading = await screen.findByRole('button', { name: /Resolutions/ });
        const section = heading.closest('section')!;
        const entries = within(section).getAllByRole('listitem');
        expect(entries).toHaveLength(2);
        expect(entries[0]).toHaveTextContent('Line 2 · Not supplied');
        expect(entries[0]).toHaveTextContent('Mapped to product DEV-20L (was DEV-20)');
        expect(entries[0]).toHaveTextContent('Note: Customer still uses the old code');
        expect(entries[1]).toHaveTextContent('Line 1 · Not full shippers');
        expect(entries[1]).toHaveTextContent('Kept the quantity as ordered: 25');
    });

    it('shows the linked customer and delivery address', async () => {
        vi.mocked(getOrder).mockResolvedValue(
            fixture({
                customer: { id: 4, name: 'Velvet Roots', gstin: '27AABCV1234Z1Z5' },
                shipToAddress: {
                    id: 9,
                    name: 'Warehouse Two',
                    address: 'Peenya, Bengaluru',
                    city: null,
                    region: null,
                    postalCode: null,
                    isDefault: true,
                },
            }),
        );
        renderDetail();

        const section = (await screen.findByRole('button', { name: /^Customer$/ })).closest('section')!;
        expect(section).toHaveTextContent('Velvet Roots');
        expect(section).toHaveTextContent('27AABCV1234Z1Z5');
        expect(section).toHaveTextContent('Warehouse Two');
        expect(section).toHaveTextContent('Peenya, Bengaluru');
    });

    it('shows each product thumbnail beside its line, and a placeholder when there is none', async () => {
        const hash = 'a'.repeat(32);
        vi.mocked(getOrder).mockResolvedValue(
            fixture({ productImages: { '1': `/api/v1/products/7/image?v=${hash}.png` } }),
        );
        renderDetail();
        const withImage = (await screen.findByText('Hair Color Cream')).closest('tr, [role="row"]') as HTMLElement;
        const without = screen.getByText('Hair Developer').closest('tr, [role="row"]') as HTMLElement;

        expect(withImage.querySelector('img')?.getAttribute('src')).toContain(`/products/7/image?v=${hash}.png`);
        expect(without.querySelector('img')).toBeNull();
        expect(without.querySelector('.po-product-image svg')).not.toBeNull();
    });

    it('has no resolutions section when nothing needed resolving', async () => {
        vi.mocked(getOrder).mockResolvedValue(fixture());
        renderDetail();
        await screen.findByText('Chromatica Labs');
        expect(screen.queryByRole('button', { name: /Resolutions/ })).not.toBeInTheDocument();
    });
});
