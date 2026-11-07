import { render, screen, waitFor, within } from '@testing-library/react';
import { lookupCustomers } from '@/infra/api/po-automation/customers';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportAllOrdersExcel, getOrder, listOrders } from '@/infra/api/po-automation/orders';
import type { OrderDetails, OrderList, OrdersQuery } from '@/infra/api/po-automation/contracts/orders';
import translations from '../../../../public/locales/en/common.json';
import PurchaseOrdersPage from './pages/purchase-orders-page';

vi.mock('@/infra/api/po-automation/orders', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/infra/api/po-automation/orders')>()),
    listOrders: vi.fn(),
    getOrder: vi.fn(),
    exportAllOrdersExcel: vi.fn(),
}));

vi.mock('@/infra/api/po-automation/customers', () => ({ lookupCustomers: vi.fn() }));

const testI18n = i18next.createInstance();

beforeAll(async () => {
    await testI18n.init({
        lng: 'en',
        defaultNS: 'common',
        fallbackLng: 'en',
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

type Order = OrderList['items'][number];

function order(id: number, changes: Partial<Order> = {}): Order {
    return {
        id,
        sourceRequestId: id + 200,
        poNumber: `PO-2026-${id}`,
        poDate: '2026-10-07',
        buyerName: 'Velvet Roots Beauty',
        supplierName: 'Chromatica Labs',
        grandTotal: '85384.80',
        currency: 'INR',
        acceptedAt: '2026-10-09T10:24:00+00:00',
        createdAt: '2026-10-10T10:24:00+00:00',
        itemCount: 2,
        requestedDeliveryDate: '2026-10-15',
        paymentTerms: 'Net 30 days',
        shipToName: 'Warehouse Two',
        deliveryPlan: null,
        ...changes,
    };
}

const originals: Order[] = [
    order(11),
    order(12, { buyerName: 'ABC Manufacturing', poNumber: 'ABC-456', grandTotal: null, currency: 'INR' }),
    order(13, { buyerName: 'Retail Beauty Co.', supplierName: 'Hair Color Products', currency: 'INR' }),
];

let records: Order[] = originals;

function fixtureList(query: OrdersQuery = {}): OrderList {
    const search = query.search?.toLowerCase();
    const filtered = records.filter(
        (row) =>
            !search ||
            [row.poNumber, row.buyerName, row.supplierName].some((value) => value.toLowerCase().includes(search)),
    );
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    return {
        items: filtered.slice((page - 1) * pageSize, page * pageSize),
        page,
        pageSize,
        total: filtered.length,
        totalPages: Math.ceil(filtered.length / pageSize),
    };
}

function LocationProbe() {
    const location = useLocation();
    return <output data-testid="orders-location">{location.pathname + location.search}</output>;
}

function renderPage(path = '/purchase-orders') {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const result = render(
        <I18nextProvider i18n={testI18n}>
            <QueryClientProvider client={client}>
                <MemoryRouter initialEntries={[path]}>
                    <Routes>
                        <Route
                            path="/purchase-orders"
                            element={
                                <>
                                    <PurchaseOrdersPage />
                                    <LocationProbe />
                                </>
                            }
                        />
                        <Route path="/purchase-orders/:orderId" element={<div>Order details placeholder</div>} />
                    </Routes>
                </MemoryRouter>
            </QueryClientProvider>
        </I18nextProvider>,
    );
    return { ...result, client };
}

beforeEach(() => {
    records = originals;
    vi.mocked(listOrders).mockImplementation(async (query) => fixtureList(query));
});

afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('Purchase Orders page backed by the accepted-orders API', () => {
    it('applies a quick customer through the listOrders and keeps other bookmarked filters when clearing it', async () => {
        const user = userEvent.setup();
        vi.mocked(lookupCustomers).mockResolvedValue({
            items: [{ name: 'Selected Customer' }],
            page: 1,
            pageSize: 20,
            total: 1,
            totalPages: 1,
        });
        renderPage(
            '/purchase-orders?search=Velvet&dateFrom=2026-10-01&dateTo=2026-10-31&minAmount=100&sortBy=buyerName&sortDirection=asc',
        );
        await user.click(screen.getByRole('button', { name: 'Customer' }));
        await user.click(await screen.findByRole('button', { name: 'Selected Customer' }));
        await waitFor(() =>
            expect(listOrders).toHaveBeenCalledWith(
                expect.objectContaining({
                    page: 1,
                    customer: 'Selected Customer',
                    search: 'Velvet',
                    dateFrom: '2026-10-01',
                    dateTo: '2026-10-31',
                    minAmount: '100',
                    sortBy: 'buyerName',
                    sortDirection: 'asc',
                }),
            ),
        );
        await user.click(screen.getByRole('button', { name: 'Customer' }));
        await user.click(screen.getByRole('button', { name: 'All Customers' }));
        await waitFor(() =>
            expect(listOrders).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    page: 1,
                    search: 'Velvet',
                    dateFrom: '2026-10-01',
                    dateTo: '2026-10-31',
                    minAmount: '100',
                }),
            ),
        );
        expect(screen.getByTestId('orders-location')).not.toHaveTextContent('customer=');
    });
    it('applies drawer filters through the API while preserving search and sorting and resetting the page', async () => {
        const user = userEvent.setup();
        records = Array.from({ length: 22 }, (_, index) =>
            order(index + 1, { buyerName: `Buyer Beauty ${index + 1}` }),
        );
        renderPage('/purchase-orders?page=2&pageSize=10&search=Beauty&sortBy=buyerName&sortDirection=desc');
        await screen.findByText('11–20 of 22 purchase orders');
        await user.click(screen.getByRole('button', { name: 'Advanced Filters' }));
        await user.type(screen.getByLabelText('Minimum'), '10000');
        await user.click(screen.getByRole('button', { name: 'Apply Filters' }));
        await waitFor(() =>
            expect(listOrders).toHaveBeenCalledWith({
                page: 1,
                pageSize: 10,
                search: 'Beauty',
                sortBy: 'buyerName',
                sortDirection: 'desc',
                minAmount: '10000',
            }),
        );
        expect(screen.getByTestId('orders-location')).toHaveTextContent('minAmount=10000');
        expect(screen.getByTestId('orders-location')).not.toHaveTextContent('page=2');
    });
    it('renders real customer/PO identity, dates, amounts, and view links', async () => {
        renderPage();
        expect(await screen.findByRole('link', { name: 'Velvet Roots Beauty' })).toHaveAttribute(
            'href',
            '/purchase-orders/11',
        );
        expect(screen.getByRole('link', { name: 'ABC Manufacturing' })).toHaveAttribute('href', '/purchase-orders/12');
        expect(screen.queryByRole('columnheader', { name: /Supplier/ })).not.toBeInTheDocument();
        expect(screen.queryByText('Chromatica Labs')).not.toBeInTheDocument();
        expect(screen.getByText('PO-2026-11')).toBeInTheDocument();
        expect(screen.getAllByText(/85,384\.80/).length).toBeGreaterThanOrEqual(1);
        expect(screen.getByText('—')).toBeInTheDocument();
        expect(screen.getByText('1–3 of 3 purchase orders')).toBeInTheDocument();
        expect(screen.getAllByRole('link', { name: 'View' })).toHaveLength(3);
        expect(screen.getByRole('searchbox')).toHaveAttribute(
            'placeholder',
            'Search by PO number, customer or supplier',
        );
        expect(screen.getByRole('button', { name: 'Page 1' })).toHaveTextContent(/^1$/);
        expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
            'PO Number',
            'Customer',
            'Line Items',
            'Amount',
            'Delivery Date',
            'Delivery plan',
            'Created Date',
            'Action',
        ]);
        expect(screen.getAllByText('Oct 15, 2026')).toHaveLength(3);
        expect(screen.getAllByText('Oct 10, 2026')).toHaveLength(3);
        expect(screen.queryByText('Oct 7, 2026')).not.toBeInTheDocument();
        expect(screen.getByRole('columnheader', { name: /Created Date/ })).toHaveAttribute('aria-sort', 'descending');
        expect(screen.queryByText(/Accepted Oct/)).not.toBeInTheDocument();
        expect(vi.mocked(listOrders)).toHaveBeenCalledWith({ page: 1, pageSize: 20 });
        // Neither source nor order processing status is included in this backend contract.
        expect(screen.queryByText('Gmail')).not.toBeInTheDocument();
        expect(screen.queryByText('Processing')).not.toBeInTheDocument();
    });

    it('loads line items only when expanded and collapses without navigation', async () => {
        const user = userEvent.setup();
        vi.mocked(getOrder).mockResolvedValue(fixture());
        renderPage();
        const expand = await screen.findByRole('button', { name: 'Expand items for Velvet Roots Beauty' });
        expect(getOrder).not.toHaveBeenCalled();
        await user.click(expand);
        expect(await screen.findByText('Hair Color Cream')).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: /Line items/ })).not.toBeInTheDocument();
        const lineItems = screen.getByRole('table', { name: 'Line items' });
        expect(
            within(lineItems)
                .getAllByRole('columnheader')
                .map((header) => header.textContent),
        ).toEqual(['#', 'Product Name', 'Quantity', 'Unit Price', 'Amount']);
        expect(within(lineItems).queryByText('HC-1N')).not.toBeInTheDocument();
        const firstLine = within(lineItems).getAllByRole('row')[1];
        expect(within(firstLine).getAllByRole('cell')[0]).toHaveTextContent(/^1$/);
        expect(within(firstLine).getAllByRole('cell')[1]).toHaveTextContent('Hair Color Cream');
        expect(getOrder).toHaveBeenCalledWith(11);
        await user.click(screen.getByRole('button', { name: 'Collapse items for Velvet Roots Beauty' }));
        expect(screen.queryByText('Hair Color Cream')).not.toBeInTheDocument();
        expect(screen.getByTestId('orders-location')).toHaveTextContent('/purchase-orders');
    });

    it('retries a failed line item fetch without losing the list', async () => {
        const user = userEvent.setup();
        vi.mocked(getOrder).mockRejectedValueOnce(new Error('offline')).mockResolvedValue(fixture());
        renderPage();
        await user.click(await screen.findByRole('button', { name: 'Expand items for Velvet Roots Beauty' }));
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('Unable to load line items.');
        await user.click(within(alert).getByRole('button', { name: 'Try again' }));
        expect(await screen.findByText('Hair Color Cream')).toBeInTheDocument();
    });

    it('preserves bookmarked page sizes without displaying a page size selector', async () => {
        records = Array.from({ length: 22 }, (_, index) => order(index + 1, { buyerName: `Buyer ${index + 1}` }));
        renderPage('/purchase-orders?page=2&pageSize=10');
        expect(await screen.findByRole('link', { name: 'Buyer 11' })).toBeInTheDocument();
        expect(screen.getByText('11–20 of 22 purchase orders')).toBeInTheDocument();
        expect(screen.queryByLabelText('Rows per page')).not.toBeInTheDocument();
        expect(screen.getByTestId('orders-location')).toHaveTextContent('pageSize=10');
        expect(listOrders).toHaveBeenCalledWith({ page: 2, pageSize: 10 });
    });

    it('keeps search, export and creation controls in the card and sorts through the server', async () => {
        const user = userEvent.setup();
        renderPage('/purchase-orders?page=2&pageSize=10&search=Beauty');
        await screen.findByRole('link', { name: 'Velvet Roots Beauty' });
        expect(screen.queryByRole('button', { name: 'Columns' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Advanced Filters' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Export' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'New Purchase Order' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Export All to Excel' })).toBeEnabled();
        const customer = screen.getByRole('columnheader', { name: /Customer/ });
        await user.click(customer);
        await waitFor(() =>
            expect(listOrders).toHaveBeenCalledWith({
                page: 1,
                pageSize: 10,
                search: 'Beauty',
                sortBy: 'buyerName',
                sortDirection: 'asc',
            }),
        );
        expect(customer).toHaveAttribute('aria-sort', 'ascending');
        expect(within(customer).getByTitle('Sort Customer descending')).toBeInTheDocument();
        expect(screen.getByTestId('orders-location')).toHaveTextContent('sortBy=buyerName');
        await user.click(customer);
        await waitFor(() => expect(customer).toHaveAttribute('aria-sort', 'descending'));
        expect(within(customer).getByTitle('Reset to default order')).toBeInTheDocument();
        expect(listOrders).toHaveBeenCalledWith({
            page: 1,
            pageSize: 10,
            search: 'Beauty',
            sortBy: 'buyerName',
            sortDirection: 'desc',
        });
        await user.click(customer);
        await waitFor(() => expect(customer).not.toHaveAttribute('aria-sort', 'descending'));
        expect(screen.getByTestId('orders-location')).not.toHaveTextContent('sortBy=');
        expect(screen.getByTestId('orders-location')).not.toHaveTextContent('sortDirection=');
        expect(listOrders).toHaveBeenLastCalledWith({ page: 1, pageSize: 10, search: 'Beauty' });
        expect(screen.getByRole('columnheader', { name: /Created Date/ })).toHaveAttribute('aria-sort', 'descending');
    });

    it('cycles Created Date sorting and restores the newest-first default', async () => {
        const user = userEvent.setup();
        renderPage();
        await screen.findByRole('link', { name: 'Velvet Roots Beauty' });
        const created = screen.getByRole('columnheader', { name: /Created Date/ });
        await user.click(created);
        await waitFor(() =>
            expect(listOrders).toHaveBeenLastCalledWith({
                page: 1,
                pageSize: 20,
                sortBy: 'createdAt',
                sortDirection: 'asc',
            }),
        );
        expect(created).toHaveAttribute('aria-sort', 'ascending');
        await user.click(created);
        await waitFor(() =>
            expect(listOrders).toHaveBeenLastCalledWith({
                page: 1,
                pageSize: 20,
                sortBy: 'createdAt',
                sortDirection: 'desc',
            }),
        );
        await user.click(created);
        await waitFor(() => expect(screen.getByTestId('orders-location')).not.toHaveTextContent('sortBy='));
        expect(listOrders).toHaveBeenLastCalledWith({ page: 1, pageSize: 20 });
        expect(created).toHaveAttribute('aria-sort', 'descending');
    });

    it('expands and collapses line items from the Items column', async () => {
        const user = userEvent.setup();
        vi.mocked(getOrder).mockResolvedValue(fixture());
        renderPage();
        const reference = await screen.findByRole('link', { name: 'PO-2026-11' });
        const row = reference.closest('tr')!;
        expect(within(row).getAllByRole('button', { name: '2 items' })).toHaveLength(1);
        await user.click(within(row).getByRole('button', { name: '2 items' }));
        expect(await screen.findByText('Hair Color Cream')).toBeInTheDocument();
        expect(getOrder).toHaveBeenCalledWith(11);
        await user.click(within(row).getByRole('button', { name: '2 items' }));
        expect(screen.queryByText('Hair Color Cream')).not.toBeInTheDocument();
    });

    it('shows missing delivery and disables expansion for zero items', async () => {
        records = [order(11, { requestedDeliveryDate: null, paymentTerms: null, shipToName: null, itemCount: 0 })];
        renderPage();
        const reference = await screen.findByRole('link', { name: 'PO-2026-11' });
        const row = reference.closest('tr')!;
        expect(within(row).getByText('—')).toBeInTheDocument();
        expect(within(row).getByRole('button', { name: '0 items' })).toBeDisabled();
        expect(screen.getByText('1–1 of 1 purchase order')).toBeInTheDocument();
        expect(getOrder).not.toHaveBeenCalled();
    });

    it('navigates to the detail route with the actual server order ID', async () => {
        const user = userEvent.setup();
        renderPage();
        await user.click(await screen.findByRole('link', { name: 'Velvet Roots Beauty' }));
        expect(screen.getByText('Order details placeholder')).toBeInTheDocument();
    });

    it('debounces server-side search and updates the URL', async () => {
        const user = userEvent.setup();
        renderPage();
        expect(await screen.findByRole('link', { name: 'Velvet Roots Beauty' })).toBeInTheDocument();
        await user.type(screen.getByRole('searchbox', { name: 'Search purchase orders' }), 'ABC');
        await waitFor(() => expect(screen.getByTestId('orders-location')).toHaveTextContent('search=ABC'));
        expect(await screen.findByRole('link', { name: 'ABC Manufacturing' })).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'Velvet Roots Beauty' })).not.toBeInTheDocument();
        expect(vi.mocked(listOrders).mock.calls.some(([query]) => query?.search === 'ABC')).toBe(true);
    });

    it('uses backend pagination metadata and navigates between pages', async () => {
        const user = userEvent.setup();
        records = Array.from({ length: 22 }, (_, index) => order(index + 1, { buyerName: `Buyer ${index + 1}` }));
        renderPage();
        await user.click(await screen.findByRole('button', { name: 'Page 2' }));
        expect(await screen.findByRole('link', { name: 'Buyer 21' })).toBeInTheDocument();
        expect(screen.getByText('21–22 of 22 purchase orders')).toBeInTheDocument();
        expect(screen.getByTestId('orders-location')).toHaveTextContent('page=2');
        expect(vi.mocked(listOrders).mock.calls.some(([query]) => query?.page === 2 && query?.pageSize === 20)).toBe(
            true,
        );
    });

    it('clamps an out-of-range bookmarked page instead of showing a misleading empty state', async () => {
        renderPage('/purchase-orders?page=19');
        expect(await screen.findByRole('link', { name: 'Velvet Roots Beauty' })).toBeInTheDocument();
        await waitFor(() => expect(screen.getByTestId('orders-location')).not.toHaveTextContent('page=19'));
    });

    it('shows an accurate empty state for no orders', async () => {
        records = [];
        renderPage();
        expect(await screen.findByText('No Purchase Orders Yet')).toBeInTheDocument();
        expect(screen.getByText('No purchase orders')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Export All to Excel' })).toBeDisabled();
        expect(screen.queryByRole('link', { name: 'Velvet Roots Beauty' })).not.toBeInTheDocument();
    });

    it('shows a distinct empty state when search has no matches', async () => {
        renderPage('/purchase-orders?search=DoesNotExist');
        expect(await screen.findByText('No Matching Purchase Orders')).toBeInTheDocument();
        await waitFor(() => expect(screen.getByRole('button', { name: 'Export All to Excel' })).toBeEnabled());
        expect(listOrders).toHaveBeenCalledWith({ page: 1, pageSize: 1 });
    });

    it('keeps export disabled for an empty application even when a search is present', async () => {
        records = [];
        renderPage('/purchase-orders?search=Anything');
        expect(await screen.findByText('No Matching Purchase Orders')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Export All to Excel' })).toBeDisabled();
    });

    it('exports all orders from a search with no matches without passing search or page filters', async () => {
        const user = userEvent.setup();
        const createUrl = vi.fn(() => 'blob:all-orders');
        const revokeUrl = vi.fn();
        vi.stubGlobal(
            'URL',
            class extends URL {
                static createObjectURL = createUrl;
                static revokeObjectURL = revokeUrl;
            },
        );
        const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
        vi.mocked(exportAllOrdersExcel).mockResolvedValue(
            new Blob(['xlsx'], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
        );
        renderPage('/purchase-orders?search=DoesNotExist');
        expect(await screen.findByText('No Matching Purchase Orders')).toBeInTheDocument();
        const exportButton = screen.getByRole('button', { name: 'Export All to Excel' });
        await waitFor(() => expect(exportButton).toBeEnabled());
        expect(exportButton.closest('.po-list-toolbar-actions')).toContainElement(
            screen.getByRole('button', { name: 'New Purchase Order' }),
        );
        await user.click(exportButton);
        await waitFor(() => expect(download).toHaveBeenCalledOnce());
        expect(exportAllOrdersExcel).toHaveBeenCalledExactlyOnceWith(expect.any(AbortSignal));
        expect(screen.getByTestId('orders-location')).toHaveTextContent('search=DoesNotExist');
        await waitFor(() => expect(revokeUrl).toHaveBeenCalledWith('blob:all-orders'), { timeout: 2000 });
    });

    it('shows a loading state while the API is pending', () => {
        vi.mocked(listOrders).mockImplementation(() => new Promise<OrderList>(() => undefined));
        renderPage();
        expect(screen.getByText('Loading purchase orders…')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Export All to Excel' })).toBeDisabled();
    });

    it('shows a recoverable error with a working retry action', async () => {
        const user = userEvent.setup();
        vi.mocked(listOrders).mockRejectedValue(new Error('offline'));
        renderPage();
        const alert = await screen.findByRole('alert');
        expect(within(alert).getByText('Unable to load information')).toBeInTheDocument();
        vi.mocked(listOrders).mockImplementation(async (query) => fixtureList(query));
        await user.click(within(alert).getByRole('button', { name: 'Try again' }));
        expect(await screen.findByRole('link', { name: 'Velvet Roots Beauty' })).toBeInTheDocument();
    });
});
