import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrderDetails } from '@/infra/api/po-automation/contracts/orders';
import { getOrder } from '@/infra/api/po-automation/orders';
import translations from '../../../../public/locales/en/common.json';
import PurchaseOrderDetailPage from './pages/purchase-order-detail-page';

vi.mock('@/infra/api/po-automation/orders', () => ({ getOrder: vi.fn() }));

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
        id: 35,
        sourceRequestId: 11,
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
        ...changes,
    };
}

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

beforeEach(() => vi.mocked(getOrder).mockResolvedValue(fixture()));
afterEach(() => vi.clearAllMocks());

describe('accepted Purchase Order detail', () => {
    it('loads the exact server ID and displays all sections and confirmed data', async () => {
        renderDetail();
        expect(await screen.findByRole('heading', { name: 'Velvet Roots Beauty' })).toBeInTheDocument();
        expect(getOrder).toHaveBeenCalledWith(35);
        expect(screen.getAllByText('VRB-PO-1047', { exact: false }).length).toBeGreaterThan(0);
        expect(screen.getByText('Chromatica Labs')).toBeInTheDocument();
        expect(screen.getByText('Buyer industrial estate')).toBeInTheDocument();
        expect(screen.getByText('Supplier Lane')).toBeInTheDocument();
        expect(screen.getByText('Velvet Roots Billing')).toBeInTheDocument();
        expect(screen.getByText('Warehouse Two')).toBeInTheDocument();
        expect(screen.getByText('Hair Color Cream')).toBeInTheDocument();
        expect(screen.getByText('Hair Developer')).toBeInTheDocument();
        expect(screen.getByText('HSN: 330590')).toBeInTheDocument();
        expect(screen.getByText('Pack: 100 ml')).toBeInTheDocument();
        expect(screen.getAllByText('18%').length).toBeGreaterThanOrEqual(1);
        expect(screen.getByText('Net 30 days')).toBeInTheDocument();
        expect(screen.getByText('Deliver to loading bay')).toBeInTheDocument();
        expect(screen.getByText('Call before arrival')).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Totals' })).toBeInTheDocument();
        expect(screen.getAllByText(/8,901\.15/).length).toBeGreaterThan(0);
        expect(screen.getByText('2 items')).toBeInTheDocument();
        expect(screen.getByText('Accepted')).toBeInTheDocument();
    });

    it('offers only supported source actions, with the actual accepted Request ID', async () => {
        const user = userEvent.setup();
        renderDetail();
        await screen.findByText('Chromatica Labs');
        const original = screen.getByRole('link', { name: 'Open Original File' });
        expect(original.getAttribute('href')).toMatch(/\/api\/v1\/requests\/11\/document$/);
        expect(original).toHaveAttribute('target', '_blank');
        expect(original).toHaveAttribute('rel', 'noopener noreferrer');
        expect(screen.queryByRole('button', { name: 'Download PO' })).not.toBeInTheDocument();
        expect(screen.queryByText('Order Timeline')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
        await user.click(screen.getByRole('link', { name: 'View Source Request' }));
        expect(screen.getByText('Source Request reached')).toBeInTheDocument();
    });

    it('displays missing nullable fields without inventing a currency or status history', async () => {
        const base = fixture();
        vi.mocked(getOrder).mockResolvedValue(
            fixture({
                po: {
                    ...base.po,
                    currency: null,
                    buyer: { ...base.po.buyer, gstin: null, address: null },
                    totals: { subtotal: null, discountAmount: null, taxRate: null, taxAmount: null, grandTotal: null },
                    requestedDeliveryDate: null,
                    notes: null,
                    items: [{ ...base.po.items[0], unitPrice: null, lineAmount: null, taxRate: null }],
                },
            }),
        );
        renderDetail();
        const totals = await screen.findByRole('heading', { name: 'Totals' });
        const card = totals.closest('.po-section-card');
        expect(card).not.toBeNull();
        expect(within(card as HTMLElement).getAllByText('—').length).toBeGreaterThanOrEqual(5);
        expect(screen.queryByText(/₹/)).not.toBeInTheDocument();
        expect(screen.getByText('1 item')).toBeInTheDocument();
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
});
