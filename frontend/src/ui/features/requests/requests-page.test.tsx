import { render, screen, waitFor, within } from '@testing-library/react';
import { lookupCustomers } from '@/infra/api/po-automation/customers';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { listRequests } from '@/infra/api/po-automation/requests';
import type { RequestList, RequestSummary, RequestsQuery } from '@/infra/api/po-automation/contracts/requests';
import translations from '../../../../public/locales/en/common.json';
import RequestsPage from './pages/requests-page';

vi.mock('@/infra/api/po-automation/requests', () => ({ listRequests: vi.fn() }));
vi.mock('@/infra/api/po-automation/mail', () => ({
    getMailStatus: vi
        .fn()
        .mockResolvedValue({
            configured: false,
            address: null,
            folder: 'INBOX',
            missingSettings: ['APP_MAIL_PASSWORD'],
            lastSync: null,
        }),
    syncMail: vi.fn(),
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

function request(id: number, changes: Partial<RequestSummary> = {}): RequestSummary {
    return {
        id,
        reference: id === 11 ? 'REQ-7K9M2X8P4Q6D' : 'REQ-8M3P6K9X2D7Q',
        poNumber: `VRB-PO-${id}`,
        poDate: '2026-10-09',
        buyerName: 'Velvet Roots Beauty',
        supplierName: 'Chromatica Labs',
        grandTotal: '85384.80',
        currency: 'INR',
        status: 'PENDING_REVIEW',
        source: 'EMAIL',
        documentId: id + 100,
        originalFilename: 'source.pdf',
        receivedAt: '2026-10-09T10:24:00+00:00',
        createdAt: '2026-10-09T10:24:00+00:00',
        requestedDeliveryDate: '2026-10-20',
        itemCount: 2,
        ...changes,
    };
}

const original: RequestSummary[] = [
    request(11),
    request(12, {
        poNumber: null,
        buyerName: null,
        grandTotal: null,
        currency: 'INR',
        source: 'UPLOAD',
        status: 'PROCESSING',
        originalFilename: 'incoming.xlsx',
    }),
    request(13, { buyerName: 'Retail Beauty Co.', source: 'UPLOAD', status: 'FAILED', grandTotal: null }),
];

let records: RequestSummary[] = original;

function fixtureList(query: RequestsQuery = {}): RequestList {
    const search = query.search?.toLowerCase();
    const matching = records.filter((row) => {
        if (query.source && row.source !== query.source) return false;
        if (query.status && row.status !== query.status) return false;
        if (!search) return true;
        return [row.poNumber, row.buyerName, row.supplierName, row.originalFilename].some((field) =>
            field?.toLowerCase().includes(search),
        );
    });
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    return {
        items: matching.slice((page - 1) * pageSize, page * pageSize),
        page,
        pageSize,
        total: matching.length,
        totalPages: Math.ceil(matching.length / pageSize),
    };
}

function LocationProbe() {
    const location = useLocation();
    return <output data-testid="requests-location">{location.pathname + location.search}</output>;
}

function renderPage(path = '/requests') {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const result = render(
        <I18nextProvider i18n={testI18n}>
            <QueryClientProvider client={client}>
                <MemoryRouter initialEntries={[path]}>
                    <Routes>
                        <Route
                            path="/requests"
                            element={
                                <>
                                    <RequestsPage />
                                    <LocationProbe />
                                </>
                            }
                        />
                        <Route path="/requests/:requestId" element={<div>Review route reached</div>} />
                    </Routes>
                </MemoryRouter>
            </QueryClientProvider>
        </I18nextProvider>,
    );
    return { ...result, client };
}

beforeEach(() => {
    records = original;
    vi.mocked(listRequests).mockImplementation(async (query) => fixtureList(query));
});

afterEach(() => {
    vi.clearAllMocks();
});

describe('Requests page backed by the paginated API', () => {
    it('applies a quick customer through the listRequests and keeps other bookmarked filters when clearing it', async () => {
        const user = userEvent.setup();
        vi.mocked(lookupCustomers).mockResolvedValue({
            items: [{ name: 'Selected Customer' }],
            page: 1,
            pageSize: 20,
            total: 1,
            totalPages: 1,
        });
        renderPage(
            '/requests?search=Velvet&dateFrom=2026-10-01&dateTo=2026-10-31&minAmount=100&sortBy=buyerName&sortDirection=asc',
        );
        await user.click(screen.getByRole('button', { name: 'Customer' }));
        await user.click(await screen.findByRole('button', { name: 'Selected Customer' }));
        await waitFor(() =>
            expect(listRequests).toHaveBeenCalledWith(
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
            expect(listRequests).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    page: 1,
                    search: 'Velvet',
                    dateFrom: '2026-10-01',
                    dateTo: '2026-10-31',
                    minAmount: '100',
                }),
            ),
        );
        expect(screen.getByTestId('requests-location')).not.toHaveTextContent('customer=');
    });
    it('combines amount filters with bookmarked request status, source, search and sorting', async () => {
        const user = userEvent.setup();
        renderPage('/requests?search=Velvet&source=EMAIL&status=PENDING_REVIEW&sortBy=receivedAt&sortDirection=desc');
        await screen.findByRole('link', { name: 'Velvet Roots Beauty' });
        await user.click(screen.getByRole('button', { name: /Filters, \d active/ }));
        await user.type(screen.getByLabelText('Minimum'), '10000');
        await user.click(screen.getByRole('button', { name: 'Apply Filters' }));
        await waitFor(() =>
            expect(listRequests).toHaveBeenCalledWith({
                page: 1,
                pageSize: 20,
                search: 'Velvet',
                source: 'EMAIL',
                status: 'PENDING_REVIEW',
                sortBy: 'receivedAt',
                sortDirection: 'desc',
                minAmount: '10000',
            }),
        );
        await user.click(screen.getByRole('button', { name: /Filters, \d active/ }));
        await user.click(screen.getByRole('button', { name: 'Clear Filters' }));
        await waitFor(() =>
            expect(listRequests).toHaveBeenCalledWith({
                page: 1,
                pageSize: 20,
                search: 'Velvet',
                sortBy: 'receivedAt',
                sortDirection: 'desc',
            }),
        );
        expect(screen.getByTestId('requests-location')).toHaveTextContent('search=Velvet');
        expect(screen.getByTestId('requests-location')).not.toHaveTextContent('minAmount');
        expect(screen.getByTestId('requests-location')).not.toHaveTextContent('source=');
    });
    it('displays actual server rows, status totals, source icons, and currency-aware amounts', async () => {
        renderPage();
        expect(await screen.findByRole('link', { name: 'Velvet Roots Beauty' })).toHaveAttribute(
            'href',
            '/requests/REQ-7K9M2X8P4Q6D',
        );
        expect(screen.getByRole('button', { name: 'New Purchase Order' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'incoming.xlsx' })).toHaveAttribute(
            'href',
            '/requests/REQ-8M3P6K9X2D7Q',
        );
        expect(screen.getAllByText('Email').length).toBeGreaterThanOrEqual(1);
        expect(screen.getAllByText('Upload').length).toBeGreaterThanOrEqual(1);
        expect(screen.queryByText('source.pdf')).not.toBeInTheDocument();
        expect(screen.getByRole('columnheader', { name: /Created Date/ })).toBeInTheDocument();
        expect(screen.getByRole('columnheader', { name: /Delivery Date/ })).toBeInTheDocument();
        expect(screen.getByRole('columnheader', { name: 'Line Items' })).toBeInTheDocument();
        expect(screen.getAllByText('Oct 20, 2026').length).toBeGreaterThan(0);
        const headers = screen.getAllByRole('columnheader');
        expect(headers.map((header) => header.textContent)).toEqual([
            'PO Number',
            'Customer',
            'Line Items',
            'Amount',
            'Delivery Date',
            'Created Date',
            'Status',
            'Source',
            'Action',
        ]);
        expect(headers[headers.length - 2]).toHaveTextContent('Source');
        expect(screen.getByText(/85,384\.80/)).toBeInTheDocument();
        expect(screen.getByText('1–3 of 3 requests')).toBeInTheDocument();
        expect(screen.queryByLabelText('Rows per page')).not.toBeInTheDocument();
        expect(screen.queryByRole('columnheader', { name: /Supplier/ })).not.toBeInTheDocument();
        expect(screen.queryByText('Chromatica Labs')).not.toBeInTheDocument();
        expect(vi.mocked(listRequests)).toHaveBeenCalledWith({ page: 1, pageSize: 20 });
    });

    it('preserves supported bookmarked filters with the status filter', async () => {
        renderPage('/requests?status=PROCESSING&source=UPLOAD');
        expect(await screen.findByRole('link', { name: 'incoming.xlsx' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Filters, \d active/ })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Columns' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Export' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'New Purchase Order' })).toBeInTheDocument();
        expect(listRequests).toHaveBeenCalledWith({ page: 1, pageSize: 20, status: 'PROCESSING', source: 'UPLOAD' });
    });

    it('filters accepted and rejected requests and clears status while preserving search and sort', async () => {
        const user = userEvent.setup();
        records = [request(11, { status: 'ACCEPTED' }), request(12, { status: 'REJECTED' }), request(13)];
        renderPage('/requests?search=Velvet&sortBy=receivedAt&sortDirection=desc');
        await screen.findByText('1–3 of 3 requests');
        const filter = screen.getByRole('button', { name: /Filter requests by status/ });
        await user.click(filter);
        await user.click(screen.getByRole('option', { name: 'Accepted' }));
        await waitFor(() =>
            expect(listRequests).toHaveBeenCalledWith({
                page: 1,
                pageSize: 20,
                search: 'Velvet',
                status: 'ACCEPTED',
                sortBy: 'receivedAt',
                sortDirection: 'desc',
            }),
        );
        expect(await screen.findByText('1–1 of 1 request')).toBeInTheDocument();
        expect(screen.getByTestId('requests-location')).toHaveTextContent('status=ACCEPTED');
        await user.click(filter);
        await user.click(screen.getByRole('option', { name: 'Rejected' }));
        await waitFor(() => expect(listRequests).toHaveBeenCalledWith(expect.objectContaining({ status: 'REJECTED' })));
        await user.click(filter);
        await user.click(screen.getByRole('option', { name: 'All statuses' }));
        await waitFor(() => expect(screen.getByTestId('requests-location')).not.toHaveTextContent('status='));
        expect(await screen.findByText('1–3 of 3 requests')).toBeInTheDocument();
        expect(screen.getByTestId('requests-location')).toHaveTextContent('search=Velvet');
        expect(screen.getByTestId('requests-location')).toHaveTextContent('sortBy=receivedAt');
    });

    it('debounces server-side search and uses the backend search query', async () => {
        const user = userEvent.setup();
        renderPage();
        expect(await screen.findByRole('link', { name: 'Velvet Roots Beauty' })).toBeInTheDocument();
        await user.type(screen.getByRole('searchbox', { name: 'Search requests' }), 'Retail');
        await waitFor(() => expect(screen.getByTestId('requests-location')).toHaveTextContent('search=Retail'));
        expect(await screen.findByRole('link', { name: 'Retail Beauty Co.' })).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'Velvet Roots Beauty' })).not.toBeInTheDocument();
        expect(vi.mocked(listRequests).mock.calls.some(([query]) => query?.search === 'Retail')).toBe(true);
    });

    it('sorts request headers through the API and preserves search and bookmarked filters', async () => {
        const user = userEvent.setup();
        renderPage('/requests?search=Velvet&source=EMAIL&sortBy=receivedAt&sortDirection=desc');
        await screen.findByRole('link', { name: 'Velvet Roots Beauty' });
        expect(screen.getByRole('columnheader', { name: /Created Date/ })).toHaveAttribute('aria-sort', 'descending');
        const buyer = screen.getByRole('columnheader', { name: /Customer/ });
        await user.click(buyer);
        await waitFor(() =>
            expect(listRequests).toHaveBeenCalledWith({
                page: 1,
                pageSize: 20,
                search: 'Velvet',
                source: 'EMAIL',
                sortBy: 'buyerName',
                sortDirection: 'asc',
            }),
        );
        expect(buyer).toHaveAttribute('aria-sort', 'ascending');
        await user.click(buyer);
        await waitFor(() => expect(buyer).toHaveAttribute('aria-sort', 'descending'));
        await user.click(buyer);
        await waitFor(() => expect(buyer).not.toHaveAttribute('aria-sort', 'descending'));
        expect(listRequests).toHaveBeenLastCalledWith({ page: 1, pageSize: 20, search: 'Velvet', source: 'EMAIL' });
        expect(screen.getByRole('columnheader', { name: /Created Date/ })).toHaveAttribute('aria-sort', 'descending');
    });

    it('uses the API pagination metadata and navigates to the second page', async () => {
        const user = userEvent.setup();
        records = Array.from({ length: 22 }, (_, index) => request(index + 1, { buyerName: `Buyer ${index + 1}` }));
        renderPage();
        const page2 = await screen.findByRole('button', { name: 'Page 2' });
        await user.click(page2);
        expect(await screen.findByRole('link', { name: 'Buyer 21' })).toBeInTheDocument();
        expect(screen.getByText('21–22 of 22 requests')).toBeInTheDocument();
        expect(screen.getByTestId('requests-location')).toHaveTextContent('page=2');
        expect(vi.mocked(listRequests).mock.calls.some(([query]) => query?.page === 2 && query?.pageSize === 20)).toBe(
            true,
        );
    });

    it('clamps bookmarked out-of-range page numbers to the last valid page', async () => {
        renderPage('/requests?page=19');
        expect(await screen.findByRole('link', { name: 'Velvet Roots Beauty' })).toBeInTheDocument();
        await waitFor(() => expect(screen.getByTestId('requests-location')).toHaveTextContent('/requests'));
        expect(screen.getByTestId('requests-location')).not.toHaveTextContent('page=19');
    });

    it('shows an appropriate empty message instead of placeholder customer data', async () => {
        records = [];
        renderPage();
        expect(await screen.findByText('No Requests Yet')).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'Velvet Roots Beauty' })).not.toBeInTheDocument();
    });

    it('shows a loading state while the backend response is pending', () => {
        vi.mocked(listRequests).mockImplementation(() => new Promise<RequestList>(() => undefined));
        renderPage();
        expect(screen.getByText('Loading requests…')).toBeInTheDocument();
    });

    it('shows an error state with a retry action when the backend request fails', async () => {
        const user = userEvent.setup();
        vi.mocked(listRequests).mockRejectedValue(new Error('offline'));
        renderPage();
        const alert = await screen.findByRole('alert');
        expect(within(alert).getByText('Unable to load information')).toBeInTheDocument();
        vi.mocked(listRequests).mockImplementation(async (query) => fixtureList(query));
        await user.click(within(alert).getByRole('button', { name: 'Try again' }));
        expect(await screen.findByRole('link', { name: 'Velvet Roots Beauty' })).toBeInTheDocument();
    });
});
