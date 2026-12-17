import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import translations from '../../../../../public/locales/en/common.json';
import { ApiError, ApiErrorKind } from '@/infra/api/api-error';
import type { RequestDetails } from '@/infra/api/po-automation/contracts/requests';
import {
    acceptRequest,
    applyProductMatches,
    checkRequestDuplicate,
    createLineProduct,
    getRequest,
    rejectRequest,
    resolveCustomer,
    resolveLine,
    saveRequest,
    suggestLineProducts,
    suggestRequestProducts,
} from '@/infra/api/po-automation/requests';
import { getCustomer, listCustomerMaster } from '@/infra/api/po-automation/customer-master';
import { getProduct, listProducts, updateProduct } from '@/infra/api/po-automation/products';
import { DuplicatePurchaseOrderError } from '@/infra/api/po-automation/duplicate-purchase-order';
import RequestReviewPage from '../pages/request-review-page';
import { clonePO } from './review-draft';
import { poQueryKeys } from '@/ui/query/po-query-keys';

vi.mock('react-pdf', () => ({
    pdfjs: { GlobalWorkerOptions: {} },
    Document: ({ children, file }: { children: ReactNode; file: string }) => (
        <div data-testid="pdf-document" data-file={file}>
            {children}
        </div>
    ),
    Page: () => <div>PDF page</div>,
}));

vi.mock('@/infra/api/po-automation/requests', () => ({
    getRequest: vi.fn(),
    checkRequestDuplicate: vi.fn(),
    saveRequest: vi.fn(),
    acceptRequest: vi.fn(),
    rejectRequest: vi.fn(),
    resolveLine: vi.fn(),
    createLineProduct: vi.fn(),
    resolveCustomer: vi.fn(),
    suggestLineProducts: vi.fn(),
    suggestRequestProducts: vi.fn(),
    applyProductMatches: vi.fn(),
}));

vi.mock('@/infra/api/po-automation/customer-master', () => ({ listCustomerMaster: vi.fn(), getCustomer: vi.fn() }));

vi.mock('@/infra/api/po-automation/products', () => ({
    listProducts: vi.fn(),
    getProduct: vi.fn(),
    updateProduct: vi.fn(),
}));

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

function fixture(changes: Partial<RequestDetails> = {}): RequestDetails {
    return {
        contactSubmission: null,
        productImages: {},
        printedGrandTotal: null,
        id: 11,
        reference: 'REQ-7K9M2X8P4Q6D',
        status: 'PENDING_REVIEW',
        document: {
            id: 21,
            source: 'EMAIL',
            originalFilename: 'purchase.pdf',
            mimeType: 'application/pdf',
            receivedAt: '2026-10-09T10:00:00+00:00',
        },
        senderEmail: null,
        emailSubject: null,
        po: {
            poNumber: 'VRB-PO-1047',
            poDate: '2026-10-09',
            currency: 'INR',
            buyer: { name: 'Velvet Roots', address: null, gstin: null },
            supplier: { name: 'Color Labs', address: null, gstin: null },
            billTo: { name: null, address: null },
            shipTo: { name: null, address: null },
            items: [
                {
                    lineNumber: 1,
                    productCode: 'HC-1',
                    description: 'Hair Color',
                    hsnCode: null,
                    quantity: '3.000',
                    uom: 'pieces',
                    unitPrice: '245.0000',
                    taxRate: '18.0000',
                    lineAmount: '735.00',
                },
                {
                    lineNumber: 2,
                    productCode: 'DEV-1',
                    description: 'Developer',
                    hsnCode: null,
                    quantity: '2.000',
                    uom: 'pieces',
                    unitPrice: '300.0000',
                    taxRate: '18.0000',
                    lineAmount: '600.00',
                },
            ],
            totals: { subtotal: '1335.00', taxAmount: '240.30', grandTotal: '1575.30' },
            requestedDeliveryDate: null,
            deliveryInstructions: null,
            paymentTerms: null,
            notes: null,
        },
        lineChecks: [],
        resolutions: [],
        customer: { id: 1, name: 'Velvet Roots', gstin: null },
        shipToAddress: {
            id: 2,
            name: 'Warehouse Two',
            address: 'Peenya, Bengaluru',
            city: null,
            region: null,
            postalCode: null,
            isDefault: true,
        },
        customerIssues: [],
        extractionWarnings: [
            { code: 'missing_required', field: 'buyer.address', message: 'Buyer address is missing.' },
        ],
        extraction: { jobId: 27, status: 'SUCCEEDED', attemptCount: 1, lastErrorCode: null, lastErrorMessage: null },
        rejectionReason: null,
        reviewedAt: null,
        purchaseOrderId: null,
        createdAt: '2026-10-09T10:00:00+00:00',
        updatedAt: '2026-10-09T10:00:00+00:00',
        ...changes,
    };
}

function renderReview(route = '/requests/REQ-7K9M2X8P4Q6D') {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const router = createMemoryRouter(
        [
            { path: '/requests', element: <p>Requests list reached</p> },
            { path: '/requests/:requestId', element: <RequestReviewPage /> },
            { path: '/purchase-orders/:orderId', element: <p>Confirmed order detail reached</p> },
        ],
        { initialEntries: [route] },
    );
    return {
        client,
        router,
        ...render(
            <I18nextProvider i18n={testI18n}>
                <QueryClientProvider client={client}>
                    <RouterProvider router={router} />
                </QueryClientProvider>
            </I18nextProvider>,
        ),
    };
}

beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(checkRequestDuplicate).mockResolvedValue({ existingOrder: null });
    vi.mocked(getRequest).mockResolvedValue(fixture());
    vi.mocked(saveRequest).mockResolvedValue(fixture());
    vi.mocked(acceptRequest).mockResolvedValue({
        requestId: 11,
        purchaseOrderId: 35,
        status: 'ACCEPTED',
        acceptedAt: '2026-10-09T12:00:00+00:00',
    });
    vi.mocked(rejectRequest).mockResolvedValue({
        requestId: 11,
        status: 'REJECTED',
        rejectionReason: 'Incorrect PO',
        reviewedAt: '2026-10-09T12:00:00+00:00',
    });
});

it('shows contact details as a read-only order section controlled by Collapse All', async () => {
    const user = userEvent.setup();
    vi.mocked(getRequest).mockResolvedValue(
        fixture({
            contactSubmission: {
                firstName: 'Priya',
                lastName: 'Nair',
                email: 'priya@example.com',
                phone: '+91 9876543210',
                companyName: 'Contact Company',
                message: 'Please call before delivery.',
                submittedAt: '2026-10-15T12:00:00Z',
            },
        }),
    );
    renderReview();
    const section = await screen.findByRole('region', { name: 'Contact Details' });
    expect(within(section).getByText('Contact Company')).toBeInTheDocument();
    expect(within(section).queryByRole('textbox')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Collapse All' }));
    expect(screen.getByRole('button', { name: 'Contact Details' })).toHaveAttribute('aria-expanded', 'false');
    await user.click(screen.getByRole('button', { name: 'Expand All' }));
    expect(screen.getByRole('button', { name: 'Contact Details' })).toHaveAttribute('aria-expanded', 'true');
    expect(within(section).getByText('Please call before delivery.')).toBeVisible();
});

describe('processing request details', () => {
    let client: QueryClient;

    beforeEach(() => {
        vi.useFakeTimers();
        focusManager.setFocused(true);
        const original = fixture();
        vi.mocked(getRequest).mockResolvedValue(
            fixture({
                status: 'PROCESSING',
                po: {
                    ...original.po,
                    poNumber: null,
                    poDate: null,
                    buyer: { name: null, address: null, gstin: null },
                    supplier: { name: null, address: null, gstin: null },
                    items: [],
                },
                extraction: { ...original.extraction!, status: 'RUNNING' },
            }),
        );
    });

    afterEach(() => {
        cleanup();
        client?.clear();
        focusManager.setFocused(undefined);
        vi.useRealTimers();
    });

    async function advance(milliseconds: number) {
        await act(async () => {
            await vi.advanceTimersByTimeAsync(milliseconds);
        });
    }

    async function openProcessing() {
        const view = renderReview();
        client = view.client;
        await advance(10);
        await act(async () => {
            await vi.dynamicImportSettled();
        });
        await advance(10);
        return view;
    }

    it('keeps the PDF visible and fills the same request after polling, then stops polling', async () => {
        const { unmount } = await openProcessing();
        expect(screen.getByText('Extracting Order Details…')).toBeInTheDocument();
        expect(screen.getByTestId('pdf-document')).toBeInTheDocument();
        expect(screen.getByText('Processing').parentElement?.querySelector('svg')).toHaveClass(
            'po-status-chip-spinner',
        );
        expect(screen.queryByText('Not provided')).not.toBeInTheDocument();
        expect(screen.queryByText('Customer not provided')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Collapse All' })).not.toBeInTheDocument();

        vi.mocked(getRequest).mockResolvedValue(fixture());
        await advance(5_010);
        expect(screen.queryByText('Extracting Order Details…')).not.toBeInTheDocument();
        expect(screen.getByRole('textbox', { name: /^PO Number/ })).toHaveValue('VRB-PO-1047');
        expect(screen.getByRole('textbox', { name: /^Customer Name/ })).toHaveValue('Velvet Roots');
        expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled();
        expect(screen.getByTestId('pdf-document')).toBeInTheDocument();
        const calls = vi.mocked(getRequest).mock.calls.length;
        await advance(20_000);
        expect(getRequest).toHaveBeenCalledTimes(calls);
        unmount();
        await advance(10_000);
        expect(getRequest).toHaveBeenCalledTimes(calls);
    });

    it('does not overlap slow polling or poll a hidden tab, and refreshes on focus', async () => {
        await openProcessing();
        let finish!: (value: RequestDetails) => void;
        vi.mocked(getRequest).mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    finish = resolve;
                }),
        );
        await advance(15_000);
        expect(getRequest).toHaveBeenCalledTimes(2);
        act(() => focusManager.setFocused(false));
        await act(async () => {
            finish(fixture({ status: 'PROCESSING' }));
        });
        await advance(10);
        const calls = vi.mocked(getRequest).mock.calls.length;
        await advance(20_000);
        expect(getRequest).toHaveBeenCalledTimes(calls);
        vi.mocked(getRequest).mockResolvedValue(fixture());
        act(() => focusManager.setFocused(true));
        await advance(10);
        expect(getRequest).toHaveBeenCalledTimes(calls + 1);
        expect(screen.getByRole('textbox', { name: /^Customer Name/ })).toHaveValue('Velvet Roots');
    });

    it('keeps the PDF through a refresh error, stops on extraction failure, and allows manual refresh', async () => {
        await openProcessing();
        vi.mocked(getRequest).mockRejectedValueOnce(new Error('Temporary network failure'));
        await advance(5_010);
        expect(screen.getByText('Unable to refresh. Try again.')).toBeInTheDocument();
        expect(screen.getByTestId('pdf-document')).toBeInTheDocument();
        vi.mocked(getRequest).mockResolvedValue(fixture({ status: 'FAILED' }));
        await advance(5_010);
        expect(screen.getByText('Unable to Extract Order Details')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument();
        const calls = vi.mocked(getRequest).mock.calls.length;
        await advance(20_000);
        expect(getRequest).toHaveBeenCalledTimes(calls);
        vi.mocked(getRequest).mockResolvedValue(fixture());
        fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
        await advance(10);
        expect(screen.getByRole('textbox', { name: /^PO Number/ })).toHaveValue('VRB-PO-1047');
        expect(screen.getByTestId('pdf-document')).toBeInTheDocument();
    });

    it('preserves review corrections when the query is refreshed after extraction', async () => {
        await openProcessing();
        vi.mocked(getRequest).mockResolvedValue(fixture());
        await advance(5_010);
        fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: 'Keep my correction' } });
        vi.mocked(getRequest).mockResolvedValue(fixture({ po: { ...fixture().po, notes: 'Server note' } }));
        await act(async () => {
            await client.refetchQueries({ queryKey: poQueryKeys.requests.detail('REQ-7K9M2X8P4Q6D') });
        });
        await advance(10);
        expect(screen.getByRole('textbox', { name: 'Notes' })).toHaveValue('Keep my correction');
        const calls = vi.mocked(getRequest).mock.calls.length;
        act(() => focusManager.setFocused(false));
        act(() => focusManager.setFocused(true));
        await advance(20_000);
        expect(getRequest).toHaveBeenCalledTimes(calls);
        expect(screen.getByRole('textbox', { name: 'Notes' })).toHaveValue('Keep my correction');
    });
});

describe('request review workspace', () => {
    it('shows duplicate information on opening and rechecks unsaved identity edits without saving', async () => {
        vi.mocked(checkRequestDuplicate).mockResolvedValueOnce({
            existingOrder: {
                id: 9,
                poNumber: 'VRB-PO-1047',
                customerName: 'Velvet Roots',
                acceptedAt: '2026-10-08T12:00:00Z',
            },
        });
        renderReview();
        const banner = await screen.findByRole('status', { name: 'Purchase Order Already Exists' });
        expect(within(banner).getByRole('link')).toHaveAttribute('href', '/purchase-orders/9');
        expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled();
        fireEvent.change(screen.getByRole('textbox', { name: /^Customer Name/ }), {
            target: { value: 'Corrected Customer' },
        });
        expect(screen.queryByRole('status', { name: 'Purchase Order Already Exists' })).not.toBeInTheDocument();
        fireEvent.change(screen.getByRole('textbox', { name: /^PO Number/ }), { target: { value: 'CORRECTED-PO' } });
        await waitFor(() => expect(checkRequestDuplicate).toHaveBeenCalledTimes(2));
        expect(checkRequestDuplicate).toHaveBeenLastCalledWith(
            'REQ-7K9M2X8P4Q6D',
            { customerName: 'corrected customer', poNumber: 'corrected-po' },
            expect.any(AbortSignal),
        );
        expect(saveRequest).not.toHaveBeenCalled();
        expect(acceptRequest).not.toHaveBeenCalled();
    });
    it('redirects an older numeric link to the stable reference URL', async () => {
        const { router } = renderReview('/requests/11');
        await waitFor(() => expect(router.state.location.pathname).toBe('/requests/REQ-7K9M2X8P4Q6D'));
        expect(getRequest).toHaveBeenCalledWith('11');
        expect(await screen.findByRole('heading', { level: 1, name: 'Velvet Roots' })).toBeInTheDocument();
    });

    it('groups delivery and terms together after items and totals in all five sections', async () => {
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        // The customer panel sits above the five collapsible sections.
        expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual([
            'Customer',
            'Order Details',
            'Customer & Supplier',
            'Billing & Shipping',
            'Items & Totals',
            'Delivery & Terms',
        ]);
        const parties = within(screen.getByRole('region', { name: 'Customer & Supplier' }));
        expect(
            within(parties.getByRole('group', { name: 'Customer' })).getByRole('textbox', { name: /^Customer Name/ }),
        ).toBeInTheDocument();
        expect(
            within(parties.getByRole('group', { name: 'Supplier' })).getByRole('textbox', { name: /^Supplier Name/ }),
        ).toBeInTheDocument();
        const addresses = within(screen.getByRole('region', { name: 'Billing & Shipping' }));
        const shippingGroup = addresses.getByRole('group', { name: 'Shipping' });
        const shipping = within(shippingGroup);
        expect(shipping.getByRole('textbox', { name: 'Shipping Address' })).toHaveAttribute('maxlength', '500');
        expect(shipping.queryByRole('group', { name: 'Delivery Date' })).not.toBeInTheDocument();
        expect(addresses.queryByRole('group', { name: 'Delivery Date' })).not.toBeInTheDocument();
        expect(addresses.queryByRole('textbox', { name: 'Delivery Instructions' })).not.toBeInTheDocument();
        const items = within(screen.getByRole('region', { name: 'Items & Totals' }));
        const table = items.getByRole('grid');
        const total = items.getByLabelText('Order totals');
        expect(table.compareDocumentPosition(total) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        const terms = within(screen.getByRole('region', { name: 'Delivery & Terms' }));
        const date = terms.getAllByRole('group', { name: 'Delivery Date' })[0];
        const instructions = terms.getByRole('textbox', { name: 'Delivery Instructions' });
        const payment = terms.getByRole('textbox', { name: 'Payment Terms' });
        const notes = terms.getByRole('textbox', { name: 'Notes' });
        expect(date.compareDocumentPosition(instructions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(instructions.compareDocumentPosition(payment) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(payment.compareDocumentPosition(notes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it.each([
        ['Billing Name', 'A'.repeat(256), 'Billing & Shipping'],
        ['Notes', 'A'.repeat(10001), 'Delivery & Terms'],
        ['Delivery Instructions', 'A'.repeat(10001), 'Delivery & Terms'],
    ])('opens the merged section and focuses invalid %s when saving', async (label, value, section) => {
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } });
        await user.click(screen.getByRole('button', { name: 'Collapse All' }));
        await user.click(screen.getByRole('button', { name: 'Save Changes' }));
        expect(screen.getByRole('button', { name: section })).toHaveAttribute('aria-expanded', 'true');
        await waitFor(() => expect(screen.getByRole('textbox', { name: label })).toHaveFocus());
        expect(saveRequest).not.toHaveBeenCalled();
    });

    it('edits PO and delivery dates with DateField segments and saves calendar dates as ISO strings', async () => {
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        const poDate = screen.getAllByRole('group', { name: /^PO Date/ })[0];
        const day = within(poDate).getByRole('spinbutton', { name: /day/i });
        await user.click(day);
        await user.keyboard('{ArrowUp}');
        const delivery = screen.getAllByRole('group', { name: 'Delivery Date' })[0];
        await user.click(within(delivery).getByRole('spinbutton', { name: /month/i }));
        await user.keyboard('11');
        await user.click(within(delivery).getByRole('spinbutton', { name: /day/i }));
        await user.keyboard('15');
        await user.click(within(delivery).getByRole('spinbutton', { name: /year/i }));
        await user.keyboard('2026');
        await user.click(screen.getByRole('button', { name: 'Save Changes' }));
        await waitFor(() => expect(saveRequest).toHaveBeenCalledOnce());
        expect(vi.mocked(saveRequest).mock.calls[0][1]).toEqual({
            poDate: '2026-10-10',
            requestedDeliveryDate: '2026-11-15',
        });
    });

    it('clears optional dates and focuses a required date segment after validation', async () => {
        const request = fixture();
        request.po.requestedDeliveryDate = '2026-11-15';
        vi.mocked(getRequest).mockResolvedValue(request);
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        const delivery = screen.getAllByRole('group', { name: 'Delivery Date' })[0];
        for (const part of ['month', 'day', 'year']) {
            const segment = within(delivery).getByRole('spinbutton', { name: new RegExp(part, 'i') });
            await user.click(segment);
            for (let digit = 0; digit < 4 && segment.hasAttribute('aria-valuenow'); digit++) {
                await user.keyboard('{Backspace}');
            }
        }
        await user.click(screen.getByRole('button', { name: 'Save Changes' }));
        await waitFor(() => expect(saveRequest).toHaveBeenCalledOnce());
        expect(vi.mocked(saveRequest).mock.calls[0][1]).toEqual({ requestedDeliveryDate: null });
        const poDate = screen.getAllByRole('group', { name: /^PO Date/ })[0];
        for (const part of ['month', 'day', 'year']) {
            const segment = within(poDate).getByRole('spinbutton', { name: new RegExp(part, 'i') });
            await user.click(segment);
            for (let digit = 0; digit < 4 && segment.hasAttribute('aria-valuenow'); digit++) {
                await user.keyboard('{Backspace}');
            }
        }
        await user.click(screen.getByRole('button', { name: 'Collapse All' }));
        await user.click(screen.getByRole('button', { name: 'Accept' }));
        expect(screen.getByRole('button', { name: 'Order Details' })).toHaveAttribute('aria-expanded', 'true');
        await waitFor(() => expect(within(poDate).getAllByRole('spinbutton')).toContain(document.activeElement));
        expect(acceptRequest).not.toHaveBeenCalled();
    });
    it('keeps INR fixed during editing and excludes currency from saved changes', async () => {
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        expect(screen.queryByText('Currency', { exact: true })).not.toBeInTheDocument();
        expect(screen.queryByText('INR', { exact: true })).not.toBeInTheDocument();
        expect(screen.queryByRole('textbox', { name: 'Currency' })).not.toBeInTheDocument();
        fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: 'INR review' } });
        await user.click(screen.getByRole('button', { name: 'Save Changes' }));
        await waitFor(() => expect(saveRequest).toHaveBeenCalledOnce());
        expect(vi.mocked(saveRequest).mock.calls[0][1]).toEqual({ notes: 'INR review' });
    });

    it('displays read-only totals, line amounts and unit prices in INR', async () => {
        const request = fixture({ status: 'ACCEPTED', purchaseOrderId: 35 });
        request.po.items[0].unitPrice = '245.1234';
        vi.mocked(getRequest).mockResolvedValue(request);
        const user = userEvent.setup();
        renderReview();
        // 735.37 + 600.00, plus 18% on each line (132.37 + 108.00).
        expect(await screen.findByLabelText('Order totals')).toHaveTextContent('Calculated total₹1,575.74');
        await user.click(await screen.findByRole('button', { name: 'Show details for line 1' }));
        const details = screen.getByRole('region', { name: 'Details for line 1' });
        expect(within(details).getByText('₹245.1234')).toBeInTheDocument();
        expect(within(details).getByText('₹735.37')).toBeInTheDocument();
    });
    it('combines quantity and unit in read-only details without the product and packing headings', async () => {
        const request = fixture({ status: 'ACCEPTED', purchaseOrderId: 35 });
        request.po.items[0] = { ...request.po.items[0], quantity: '5000.000', uom: 'Kg' };
        vi.mocked(getRequest).mockResolvedValue(request);
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        expect(await screen.findByRole('gridcell', { name: '5,000 Kg' })).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Show details for line 1' }));
        const details = screen.getByRole('region', { name: 'Details for line 1' });
        expect(within(details).getByText('5,000 Kg')).toBeInTheDocument();
        expect(within(details).queryByText('Unit of Measure')).not.toBeInTheDocument();
        expect(within(details).queryByRole('heading', { name: 'Product' })).not.toBeInTheDocument();
        expect(within(details).queryByRole('heading', { name: 'Quantity & Packing' })).not.toBeInTheDocument();
        expect(within(details).queryByRole('heading', { name: 'Pricing' })).not.toBeInTheDocument();
    });

    it('keeps quantity and unit as separate inputs for editable requests', async () => {
        const request = fixture();
        request.po.items[0] = { ...request.po.items[0], quantity: '5000.000', uom: 'Kg' };
        vi.mocked(getRequest).mockResolvedValue(request);
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        await user.click(screen.getByRole('button', { name: 'Show details for line 1' }));
        const details = screen.getByRole('region', { name: 'Details for line 1' });
        expect(within(details).getByRole('textbox', { name: /^Quantity/ })).toHaveValue('5000');
        expect(within(details).getByRole('textbox', { name: 'Unit of Measure' })).toHaveValue('Kg');
    });

    it('expands and collapses all form sections without losing edits or expanding item rows', async () => {
        const names = [
            'Order Details',
            'Customer & Supplier',
            'Billing & Shipping',
            'Items & Totals',
            'Delivery & Terms',
        ];
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        expect(screen.queryByRole('button', { name: 'Expand All' })).not.toBeInTheDocument();
        fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: 'Keep this draft' } });
        await user.click(screen.getByRole('button', { name: 'Collapse All' }));
        expect(screen.queryByRole('button', { name: 'Collapse All' })).not.toBeInTheDocument();
        for (const name of names)
            expect(screen.getByRole('button', { name })).toHaveAttribute('aria-expanded', 'false');
        await user.click(screen.getByRole('button', { name: 'Delivery & Terms' }));
        expect(screen.getByRole('textbox', { name: 'Notes' })).toHaveValue('Keep this draft');
        await user.click(screen.getByRole('button', { name: 'Expand All' }));
        await user.click(screen.getByRole('button', { name: 'Collapse All' }));
        expect(screen.queryByRole('textbox', { name: 'Notes' })).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Expand All' }));
        expect(screen.queryByRole('button', { name: 'Expand All' })).not.toBeInTheDocument();
        for (const name of names) expect(screen.getByRole('button', { name })).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByRole('textbox', { name: 'Notes' })).toHaveValue('Keep this draft');
        expect(screen.queryByRole('region', { name: /Details for line/ })).not.toBeInTheDocument();
        fireEvent.change(screen.getByRole('textbox', { name: /^Customer Name/ }), { target: { value: '' } });
        await user.click(screen.getByRole('button', { name: 'Collapse All' }));
        await user.click(screen.getByRole('button', { name: 'Accept' }));
        expect(screen.getByRole('button', { name: 'Customer & Supplier' })).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByRole('button', { name: 'Delivery & Terms' })).toHaveAttribute('aria-expanded', 'false');
        await waitFor(() => expect(screen.getByRole('textbox', { name: /^Customer Name/ })).toHaveFocus());
    });

    it('expands read-only item details directly beneath their summary row without an item count', async () => {
        vi.mocked(getRequest).mockResolvedValue(fixture({ status: 'ACCEPTED', purchaseOrderId: 35 }));
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        expect(screen.queryByText('2 items')).not.toBeInTheDocument();
        expect(screen.queryByRole('region', { name: /Details for line/ })).not.toBeInTheDocument();
        const firstToggle = await screen.findByRole('button', { name: 'Show details for line 1' });
        expect(firstToggle).toHaveAttribute('aria-expanded', 'false');
        expect(screen.getByRole('button', { name: 'Show details for line 2' })).toHaveAttribute(
            'aria-expanded',
            'false',
        );
        await user.click(firstToggle);
        const firstDetails = screen.getByRole('region', { name: 'Details for line 1' });
        expect(firstToggle).toHaveAttribute('aria-expanded', 'true');
        expect(firstToggle).toHaveAttribute('aria-controls', firstDetails.id);
        expect(firstDetails.closest('td')).toHaveAttribute('colspan', '4');
        expect(firstDetails.closest('tr')?.previousElementSibling).toBe(firstToggle.closest('tr'));
        await user.click(firstToggle);
        expect(screen.queryByRole('region', { name: 'Details for line 1' })).not.toBeInTheDocument();
        const secondToggle = screen.getByRole('button', { name: 'Show details for line 2' });
        await user.click(secondToggle);
        const secondDetails = screen.getByRole('region', { name: 'Details for line 2' });
        expect(secondDetails.closest('tr')?.previousElementSibling).toBe(secondToggle.closest('tr'));
        expect(within(secondDetails).getByText('Developer')).toBeInTheDocument();
        expect(within(secondDetails).queryByRole('textbox')).not.toBeInTheDocument();
    });

    it('preserves edits when item rows are switched or collapsed and saves the correct items', async () => {
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        expect(screen.queryByRole('textbox', { name: /^Quantity/ })).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Show details for line 1' }));
        fireEvent.change(screen.getByRole('textbox', { name: 'Line notes' }), {
            target: { value: 'Include a test certificate' },
        });
        fireEvent.change(screen.getByRole('textbox', { name: /^Quantity/ }), { target: { value: '4.000' } });
        await user.click(screen.getByRole('button', { name: 'Show details for line 2' }));
        expect(screen.queryByRole('region', { name: 'Details for line 1' })).not.toBeInTheDocument();
        fireEvent.change(screen.getByRole('textbox', { name: /^Quantity/ }), { target: { value: '8.000' } });
        await user.click(screen.getByRole('button', { name: 'Hide details for line 2' }));
        expect(screen.queryByRole('textbox', { name: /^Quantity/ })).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Show details for line 1' }));
        expect(screen.getByRole('textbox', { name: /^Quantity/ })).toHaveValue('4.000');
        await user.click(screen.getByRole('button', { name: 'Save Changes' }));
        await waitFor(() => expect(saveRequest).toHaveBeenCalledTimes(1));
        // Line amounts are calculated by the server, so they are not sent.
        const [first, second] = clonePO(fixture().po).items.map(({ lineAmount: _calculated, ...item }) => item);
        expect(vi.mocked(saveRequest).mock.calls[0][1].items).toEqual([
            { ...first, quantity: '4.000', notes: 'Include a test certificate' },
            { ...second, quantity: '8.000' },
        ]);
    });

    it('expands and focuses a different item row when acceptance finds an invalid field', async () => {
        const request = fixture();
        request.po.items[1].description = null;
        vi.mocked(getRequest).mockResolvedValue(request);
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        await user.click(screen.getByRole('button', { name: 'Accept' }));
        const details = await screen.findByRole('region', { name: 'Details for line 2' });
        const description = within(details).getByRole('textbox', { name: /^Product Description/ });
        expect(description).toHaveAttribute('aria-invalid', 'true');
        await waitFor(() => expect(description).toHaveFocus());
        expect(acceptRequest).not.toHaveBeenCalled();
    });

    it('keeps unsaved fields when collapsed and expands an invalid section before acceptance', async () => {
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: 'Keep this note' } });
        await user.click(screen.getByRole('button', { name: 'Delivery & Terms' }));
        expect(screen.queryByRole('textbox', { name: 'Notes' })).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Delivery & Terms' }));
        expect(screen.getByRole('textbox', { name: 'Notes' })).toHaveValue('Keep this note');
        fireEvent.change(screen.getByRole('textbox', { name: /^Customer Name/ }), { target: { value: '' } });
        await user.click(screen.getByRole('button', { name: 'Customer & Supplier' }));
        await user.click(screen.getByRole('button', { name: 'Accept' }));
        expect(screen.getByRole('button', { name: 'Customer & Supplier' })).toHaveAttribute('aria-expanded', 'true');
        await waitFor(() => expect(screen.getByRole('textbox', { name: /^Customer Name/ })).toHaveFocus());
        expect(acceptRequest).not.toHaveBeenCalled();
    });
    it('shows a PDF preview, grouped fields, actual warnings and hides save while unchanged', async () => {
        renderReview();
        expect(await screen.findByRole('heading', { name: 'Purchase Order' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { level: 1, name: 'Velvet Roots' })).toBeInTheDocument();
        expect(screen.getByText('VRB-PO-1047')).toBeInTheDocument();
        expect(screen.queryByText('Request #11')).not.toBeInTheDocument();
        expect(screen.queryByText('REQ-7K9M2X8P4Q6D')).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Back to Requests' })).toHaveAttribute('href', '/requests');
        expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'Workspace' })).not.toBeInTheDocument();
        expect(await screen.findByTestId('pdf-document')).toHaveAttribute(
            'data-file',
            expect.stringMatching(/\/api\/v1\/requests\/REQ-7K9M2X8P4Q6D\/document$/),
        );
        expect(screen.getByRole('heading', { name: 'Customer & Supplier' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: '1 warning' })).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByRole('region', { name: 'Review warnings' })).not.toBeInTheDocument();
        expect(screen.getByText('Buyer address is missing.')).not.toBeVisible();
        expect(screen.queryByRole('button', { name: 'Save Changes' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled();
        expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled();
        expect(screen.queryByText('All changes saved')).not.toBeInTheDocument();
        const notes = screen.getByRole('textbox', { name: 'Notes' });
        fireEvent.change(notes, { target: { value: 'Temporary edit' } });
        expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled();
        fireEvent.change(notes, { target: { value: '' } });
        expect(screen.queryByRole('button', { name: 'Save Changes' })).not.toBeInTheDocument();
    });

    it('PATCHes only changed header fields and restores a clean snapshot after saving', async () => {
        vi.mocked(saveRequest).mockImplementation(async (_, patch) => {
            const current = fixture();
            return { ...current, po: { ...current.po, notes: patch.notes ?? null } };
        });
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: 'Please verify GST' } });
        await user.click(screen.getByRole('button', { name: 'Save Changes' }));
        await waitFor(() =>
            expect(saveRequest).toHaveBeenCalledWith('REQ-7K9M2X8P4Q6D', { notes: 'Please verify GST' }),
        );
        expect(await screen.findByText('Changes saved.')).toBeInTheDocument();
        expect(screen.getByText('Changes saved.').closest('[data-slot="toast"]')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Save Changes' })).not.toBeInTheDocument();
    });

    it('sends all draft line items on line-item edits, not only the edited row', async () => {
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        await user.click(screen.getByRole('button', { name: 'Show details for line 1' }));
        fireEvent.change(screen.getByRole('textbox', { name: /^Quantity/ }), { target: { value: '9.000' } });
        await user.click(screen.getByRole('button', { name: 'Save Changes' }));
        await waitFor(() => expect(saveRequest).toHaveBeenCalledTimes(1));
        const patch = vi.mocked(saveRequest).mock.calls[0][1];
        expect(patch.items).toHaveLength(2);
        expect(patch.items?.[0].quantity).toBe('9.000');
        expect(patch.items?.[1].productCode).toBe('DEV-1');
    });

    it('blocks in-app navigation while dirty and lets users stay or explicitly discard', async () => {
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: 'Uncommitted change' } });
        await user.click(screen.getByRole('link', { name: 'Back to Requests' }));
        expect(await screen.findByRole('dialog', { name: 'Leave without saving?' })).toBeInTheDocument();
        expect(screen.queryByText('Requests list reached')).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Keep editing' }));
        expect(screen.getByRole('heading', { name: 'Purchase Order' })).toBeInTheDocument();
        await user.click(screen.getByRole('link', { name: 'Back to Requests' }));
        await user.click(screen.getByRole('button', { name: 'Discard and leave' }));
        expect(await screen.findByText('Requests list reached')).toBeInTheDocument();
    });

    it('explains that an unsupported historical document cannot be previewed', async () => {
        vi.mocked(getRequest).mockResolvedValue(
            fixture({
                document: { ...fixture().document, originalFilename: 'source.doc', mimeType: 'application/msword' },
            }),
        );
        renderReview();
        expect(await screen.findByText('Preview is unavailable for this file type.')).toBeInTheDocument();
        expect(screen.queryByTestId('pdf-document')).not.toBeInTheDocument();
    });

    it('renders an accepted Request read-only with no Save button', async () => {
        vi.mocked(getRequest).mockResolvedValue(fixture({ status: 'ACCEPTED', purchaseOrderId: 35 }));
        renderReview();
        expect(await screen.findByRole('link', { name: 'View Purchase Order' })).toBeInTheDocument();
        expect(screen.queryByText('Read-only')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Save Changes' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'View Purchase Order' })).toHaveAttribute(
            'href',
            '/purchase-orders/35',
        );
        expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
        expect(screen.getAllByText('Not provided').length).toBeGreaterThan(0);
    });
});

describe('Request decision workflow', () => {
    it('keeps warnings in a collapsed summary and opens and focuses the selected line', async () => {
        const request = fixture({ extractionWarnings: [] });
        request.po.items[0].quantity = null;
        request.po.items[1].quantity = null;
        request.extractionWarnings = [
            { code: 'invalid_quantity', field: 'items[0].quantity', message: 'A positive quantity is required.' },
            { code: 'invalid_quantity', field: 'items[1].quantity', message: 'A positive quantity is required.' },
        ];
        vi.mocked(getRequest).mockResolvedValue(request);
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        expect(screen.getByRole('button', { name: '2 warnings' })).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByRole('region', { name: /Details for line/ })).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Collapse All' }));
        await user.click(screen.getByRole('button', { name: '2 warnings' }));
        const summary = screen.getByRole('region', { name: 'Review warnings' });
        expect(within(summary).getAllByRole('button')).toHaveLength(2);
        expect(within(summary).getAllByRole('img', { name: 'Warning' })).toHaveLength(2);
        await user.click(within(summary).getByRole('button', { name: /Line 1 · Quantity/ }));
        const details = await screen.findByRole('region', { name: 'Details for line 1' });
        const quantity = within(details).getByRole('textbox', { name: /^Quantity/ });
        await waitFor(() => expect(quantity).toHaveFocus());
        expect(within(details).queryByText('Enter a quantity greater than zero.')).not.toBeInTheDocument();
        expect(quantity).not.toHaveAttribute('aria-invalid', 'true');
        fireEvent.change(quantity, { target: { value: '5' } });
        expect(screen.getByRole('button', { name: '1 warning' })).toBeInTheDocument();
        expect(within(summary).queryByRole('button', { name: /Line 1 · Quantity/ })).not.toBeInTheDocument();
        expect(within(summary).getByRole('button', { name: /Line 2 · Quantity/ })).toBeInTheDocument();
        // Removing an earlier row must preserve the remaining warning's line identity and focus target.
        await user.click(screen.getByRole('button', { name: 'Remove line 1' }));
        await user.click(within(summary).getByRole('button', { name: /Line 2 · Quantity/ }));
        const secondDetails = await screen.findByRole('region', { name: 'Details for line 2' });
        await waitFor(() => expect(within(secondDetails).getByRole('textbox', { name: /^Quantity/ })).toHaveFocus());
    });

    it('expands a line from its row, but removing a line does not expand anything', async () => {
        vi.mocked(getRequest).mockResolvedValue(fixture());
        const user = userEvent.setup();
        renderReview();
        await user.click(await screen.findByText('Hair Color'));
        expect(screen.getByRole('region', { name: 'Details for line 1' })).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Remove line 2' }));

        expect(screen.queryByRole('button', { name: 'Show details for line 2' })).not.toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'Details for line 2' })).not.toBeInTheDocument();
        expect(screen.getByRole('region', { name: 'Details for line 1' })).toBeInTheDocument();
    });

    it('collapses and expands the customer section like the other sections', async () => {
        vi.mocked(getRequest).mockResolvedValue(fixture());
        const user = userEvent.setup();
        renderReview();
        const heading = await screen.findByRole('button', { name: 'Customer' });
        expect(heading).toHaveAttribute('aria-expanded', 'true');

        await user.click(screen.getByRole('button', { name: 'Collapse All' }));
        expect(heading).toHaveAttribute('aria-expanded', 'false');

        await user.click(screen.getByRole('button', { name: 'Expand All' }));
        expect(heading).toHaveAttribute('aria-expanded', 'true');
    });

    it('opens the error summary on acceptance and preserves other line errors while correcting one', async () => {
        const request = fixture({ extractionWarnings: [] });
        request.po.items[0].quantity = null;
        request.po.items[1].quantity = null;
        vi.mocked(getRequest).mockResolvedValue(request);
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        await user.click(screen.getByRole('button', { name: 'Accept' }));
        const summary = screen.getByRole('region', { name: 'Review warnings' });
        expect(summary).toBeVisible();
        expect(within(summary).getAllByRole('img', { name: 'Error' })).toHaveLength(2);
        expect(screen.getByRole('button', { name: '2 fields need attention' })).toHaveAttribute(
            'aria-expanded',
            'true',
        );
        const details = await screen.findByRole('region', { name: 'Details for line 1' });
        const quantity = within(details).getByRole('textbox', { name: /^Quantity/ });
        await waitFor(() => expect(quantity).toHaveFocus());
        expect(quantity).toHaveAttribute('aria-invalid', 'true');
        expect(quantity).toHaveAccessibleDescription('Enter a quantity greater than zero.');
        expect(within(details).getByText('Enter a quantity greater than zero.')).toHaveClass(
            'po-review-field-error-description',
        );
        fireEvent.change(quantity, { target: { value: '5' } });
        expect(quantity).not.toHaveAttribute('aria-invalid', 'true');
        await user.click(within(summary).getByRole('button', { name: /Line 2 · Quantity/ }));
        const secondDetails = await screen.findByRole('region', { name: 'Details for line 2' });
        const secondQuantity = within(secondDetails).getByRole('textbox', { name: /^Quantity/ });
        await waitFor(() => expect(secondQuantity).toHaveFocus());
        expect(secondQuantity).toHaveAttribute('aria-invalid', 'true');
        expect(acceptRequest).not.toHaveBeenCalled();
        expect(saveRequest).not.toHaveBeenCalled();
    });

    it('uses the date component required indicator without a second manual asterisk', async () => {
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        const date = screen.getAllByRole('group', { name: /^PO Date/ })[0];
        const root = date.closest('[data-review-path="poDate"]');
        expect(root).toHaveAttribute('data-required', 'true');
        expect(root?.querySelector('.po-review-field-label')?.textContent).toBe('PO Date');
    });

    it('shows the duplicate confirmation and leaves the request editable after cancellation', async () => {
        vi.mocked(acceptRequest).mockRejectedValueOnce(
            new DuplicatePurchaseOrderError({
                id: 9,
                poNumber: 'VRB-PO-1047',
                customerName: 'Velvet Roots',
                acceptedAt: '2026-10-08T12:00:00Z',
            }),
        );
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        await user.click(screen.getByRole('button', { name: 'Accept' }));
        const dialog = await screen.findByRole('dialog', { name: 'Purchase Order Already Exists' });
        expect(within(dialog).getByText('Velvet Roots')).toBeInTheDocument();
        const view = within(dialog).getByRole('link', { name: 'View Existing Order' });
        expect(view).toHaveAttribute('href', '/purchase-orders/9');
        expect(view).toHaveAttribute('target', '_blank');
        expect(view).toHaveAttribute('rel', 'noopener noreferrer');
        expect(saveRequest).not.toHaveBeenCalled();
        await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
        await waitFor(() =>
            expect(screen.queryByRole('dialog', { name: 'Purchase Order Already Exists' })).not.toBeInTheDocument(),
        );
        expect(acceptRequest).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('textbox', { name: /^PO Number/ })).not.toHaveAttribute('readonly');
        expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled();
        expect(screen.queryByText('Unable to accept the Request. Please try again.')).not.toBeInTheDocument();
        fireEvent.change(screen.getByRole('textbox', { name: /^PO Number/ }), { target: { value: 'CORRECTED-PO' } });
        await user.click(screen.getByRole('button', { name: 'Accept' }));
        await waitFor(() => expect(acceptRequest).toHaveBeenCalledTimes(2));
        expect(acceptRequest).toHaveBeenLastCalledWith('REQ-7K9M2X8P4Q6D');
        expect(saveRequest).toHaveBeenCalledWith('REQ-7K9M2X8P4Q6D', { poNumber: 'CORRECTED-PO' });
        expect(await screen.findByText('Confirmed order detail reached')).toBeInTheDocument();
    });

    it('saves edits before checking duplicates and sends a single explicit override when confirmed', async () => {
        vi.mocked(saveRequest).mockImplementation(async (_, patch) => ({
            ...fixture(),
            po: { ...fixture().po, notes: patch.notes ?? null },
        }));
        let resolveAccept: ((value: Awaited<ReturnType<typeof acceptRequest>>) => void) | undefined;
        vi.mocked(acceptRequest)
            .mockRejectedValueOnce(
                new DuplicatePurchaseOrderError({
                    id: 9,
                    poNumber: 'VRB-PO-1047',
                    customerName: 'Velvet Roots',
                    acceptedAt: '2026-10-08T12:00:00Z',
                }),
            )
            .mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        resolveAccept = resolve;
                    }),
            );
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), {
            target: { value: 'Saved before checking' },
        });
        await user.click(screen.getByRole('button', { name: 'Accept' }));
        const dialog = await screen.findByRole('dialog', { name: 'Purchase Order Already Exists' });
        expect(saveRequest).toHaveBeenCalledExactlyOnceWith('REQ-7K9M2X8P4Q6D', { notes: 'Saved before checking' });
        await user.click(within(dialog).getByRole('button', { name: 'Accept Anyway' }));
        await waitFor(() => expect(acceptRequest).toHaveBeenCalledTimes(2));
        expect(acceptRequest).toHaveBeenLastCalledWith('REQ-7K9M2X8P4Q6D', { allowDuplicate: true });
        expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled();
        const pending = within(dialog).getByRole('button', { name: /Accepting/ });
        expect(pending).toBeDisabled();
        await user.click(pending);
        expect(acceptRequest).toHaveBeenCalledTimes(2);
        expect(saveRequest).toHaveBeenCalledTimes(1);
        resolveAccept?.({ requestId: 11, purchaseOrderId: 42, status: 'ACCEPTED', acceptedAt: '2026-10-09T12:00:00Z' });
        expect(await screen.findByText('Confirmed order detail reached')).toBeInTheDocument();
    });

    it('keeps the duplicate dialog available for retry after an override fails', async () => {
        vi.mocked(acceptRequest)
            .mockRejectedValueOnce(
                new DuplicatePurchaseOrderError({
                    id: 9,
                    poNumber: 'VRB-PO-1047',
                    customerName: 'Velvet Roots',
                    acceptedAt: '2026-10-08T12:00:00Z',
                }),
            )
            .mockRejectedValueOnce(new Error('offline'));
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        await user.click(screen.getByRole('button', { name: 'Accept' }));
        const dialog = await screen.findByRole('dialog', { name: 'Purchase Order Already Exists' });
        await user.click(within(dialog).getByRole('button', { name: 'Accept Anyway' }));
        expect(await within(dialog).findByRole('alert')).toHaveTextContent(
            'Unable to accept the Request. Please try again.',
        );
        expect(within(dialog).getByRole('button', { name: 'Accept Anyway' })).toBeEnabled();
        await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
        await waitFor(() =>
            expect(screen.queryByRole('dialog', { name: 'Purchase Order Already Exists' })).not.toBeInTheDocument(),
        );
        expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled();
    });

    it('accepts a clean valid Request directly and navigates to the returned confirmed PO', async () => {
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        await user.click(screen.getByRole('button', { name: 'Accept' }));
        expect(screen.queryByRole('dialog', { name: 'Accept Purchase Order' })).not.toBeInTheDocument();
        await waitFor(() => expect(acceptRequest).toHaveBeenCalledTimes(1));
        expect(acceptRequest).toHaveBeenCalledWith('REQ-7K9M2X8P4Q6D');
        expect(saveRequest).not.toHaveBeenCalled();
        expect(await screen.findByText('Confirmed order detail reached')).toBeInTheDocument();
    });

    it('saves dirty changes before accepting, then navigates without a dirty-state blocker', async () => {
        const calls: string[] = [];
        vi.mocked(saveRequest).mockImplementation(async (_, patch) => {
            calls.push('save');
            return { ...fixture(), po: { ...fixture().po, notes: patch.notes ?? null } };
        });
        vi.mocked(acceptRequest).mockImplementation(async () => {
            calls.push('accept');
            return { requestId: 11, purchaseOrderId: 42, status: 'ACCEPTED', acceptedAt: '2026-10-09T12:00:00+00:00' };
        });
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: 'Corrected detail' } });
        await user.click(screen.getByRole('button', { name: 'Accept' }));
        await waitFor(() => expect(acceptRequest).toHaveBeenCalledTimes(1));
        expect(calls).toEqual(['save', 'accept']);
        expect(saveRequest).toHaveBeenCalledWith('REQ-7K9M2X8P4Q6D', { notes: 'Corrected detail' });
        expect(await screen.findByText('Confirmed order detail reached')).toBeInTheDocument();
        expect(screen.queryByText('Leave without saving?')).not.toBeInTheDocument();
    });

    it('prevents a duplicate acceptance while the first request is pending', async () => {
        let resolveAccept: ((value: Awaited<ReturnType<typeof acceptRequest>>) => void) | undefined;
        vi.mocked(acceptRequest).mockImplementation(
            () =>
                new Promise<Awaited<ReturnType<typeof acceptRequest>>>((resolve) => {
                    resolveAccept = resolve;
                }),
        );
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        await user.click(screen.getByRole('button', { name: 'Accept' }));
        await waitFor(() => expect(acceptRequest).toHaveBeenCalledTimes(1));
        expect(screen.getByRole('button', { name: /Accepting…/ })).toBeDisabled();
        await user.click(screen.getByRole('button', { name: /Accepting…/ }));
        expect(acceptRequest).toHaveBeenCalledTimes(1);
        resolveAccept?.({
            requestId: 11,
            purchaseOrderId: 35,
            status: 'ACCEPTED',
            acceptedAt: '2026-10-09T12:00:00+00:00',
        });
        expect(await screen.findByText('Confirmed order detail reached')).toBeInTheDocument();
    });

    it('does not accept when saving the changed draft fails', async () => {
        vi.mocked(saveRequest).mockRejectedValue(new Error('network unavailable'));
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: 'Keep this edit' } });
        await user.click(screen.getByRole('button', { name: 'Accept' }));
        expect(
            await screen.findByText('Changes could not be saved. The Request was not accepted.'),
        ).toBeInTheDocument();
        expect(acceptRequest).not.toHaveBeenCalled();
        expect(screen.getByLabelText('Notes', { selector: 'textarea' })).toHaveValue('Keep this edit');
    });

    it('keeps the Request reviewable when backend acceptance fails', async () => {
        vi.mocked(acceptRequest).mockRejectedValue(new Error('acceptance failed'));
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        await user.click(screen.getByRole('button', { name: 'Accept' }));
        expect(await screen.findByText('Unable to accept the Request. Please try again.')).toBeInTheDocument();
        expect(screen.queryByRole('dialog', { name: 'Accept Purchase Order' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled();
    });

    it('checks required PO fields and line items before submitting acceptance', async () => {
        vi.mocked(getRequest).mockResolvedValue(
            fixture({
                po: {
                    ...fixture().po,
                    buyer: { name: null, address: null, gstin: null },
                    items: [{ ...fixture().po.items[0], quantity: '0', description: null }],
                },
            }),
        );
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        await user.click(screen.getByRole('button', { name: 'Accept' }));
        expect(screen.queryByRole('dialog', { name: 'Accept Purchase Order' })).not.toBeInTheDocument();
        expect(acceptRequest).not.toHaveBeenCalled();
        expect(
            within(screen.getByRole('region', { name: 'Review warnings' })).getByText('Enter the customer name.'),
        ).toBeVisible();
        expect(
            within(screen.getByRole('region', { name: 'Review warnings' })).getByText(
                'Enter a quantity greater than zero.',
            ),
        ).toBeVisible();
    });

    it('requires a meaningful rejection reason before invoking the API', async () => {
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        await user.click(screen.getByRole('button', { name: 'Reject' }));
        const dialog = await screen.findByRole('dialog', { name: 'Reject Purchase Order' });
        // The dialog names the PO being rejected.
        expect(within(dialog).getByText('Velvet Roots')).toBeInTheDocument();
        expect(within(dialog).getByText('VRB-PO-1047')).toBeInTheDocument();
        await user.click(
            within(screen.getByRole('dialog', { name: 'Reject Purchase Order' })).getByRole('button', {
                name: 'Reject',
            }),
        );
        expect(rejectRequest).not.toHaveBeenCalled();
        expect(screen.getByText('Enter a reason before rejecting the Request.')).toBeInTheDocument();
        await user.type(screen.getByRole('textbox', { name: 'Reason for rejection' }), '  Not our purchase order  ');
        await user.click(
            within(screen.getByRole('dialog', { name: 'Reject Purchase Order' })).getByRole('button', {
                name: 'Reject',
            }),
        );
        await waitFor(() => expect(rejectRequest).toHaveBeenCalledTimes(1));
        expect(rejectRequest).toHaveBeenCalledWith('REQ-7K9M2X8P4Q6D', 'Not our purchase order');
        expect(saveRequest).not.toHaveBeenCalled();
        expect(await screen.findByText('Incorrect PO')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
    });

    it('warns about unsaved corrections and discards them only after successful rejection', async () => {
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: 'Unsaved note' } });
        await user.click(screen.getByRole('button', { name: 'Reject' }));
        expect(await screen.findByText('Unsaved changes will be discarded.')).toBeInTheDocument();
        await user.type(screen.getByRole('textbox', { name: 'Reason for rejection' }), 'Wrong supplier');
        await user.click(
            within(screen.getByRole('dialog', { name: 'Reject Purchase Order' })).getByRole('button', {
                name: 'Reject',
            }),
        );
        await screen.findByText('Incorrect PO');
        const notes = within(screen.getByRole('region', { name: 'Delivery & Terms' })).getByText(
            'Notes',
        ).parentElement!;
        expect(within(notes).getByText('Not provided')).toBeInTheDocument();
        expect(saveRequest).not.toHaveBeenCalled();
    });

    it('preserves unsaved edits and the rejection reason when rejection fails', async () => {
        vi.mocked(rejectRequest).mockRejectedValue(new Error('network unavailable'));
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: 'Important correction' } });
        await user.click(screen.getByRole('button', { name: 'Reject' }));
        await user.type(screen.getByRole('textbox', { name: 'Reason for rejection' }), 'Invalid file');
        await user.click(
            within(screen.getByRole('dialog', { name: 'Reject Purchase Order' })).getByRole('button', {
                name: 'Reject',
            }),
        );
        expect(
            await screen.findByText('Unable to reject the Request. Your reason has not been submitted.'),
        ).toBeInTheDocument();
        expect(screen.getByLabelText('Notes', { selector: 'textarea' })).toHaveValue('Important correction');
        expect(screen.getByRole('textbox', { name: 'Reason for rejection' })).toHaveValue('Invalid file');
    });

    it('provides no decision actions for rejected Requests', async () => {
        vi.mocked(getRequest).mockResolvedValue(fixture({ status: 'REJECTED', rejectionReason: 'Wrong PO' }));
        renderReview();
        const reason = await screen.findByRole('region', { name: 'Rejected' });
        expect(within(reason).getByRole('heading', { name: 'Rejected' })).toBeInTheDocument();
        expect(within(reason).getByText('Reason:')).toBeInTheDocument();
        expect(within(reason).getByText('Wrong PO')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
    });
});

describe('line checks', () => {
    function check(lineNumber: number, changes: Partial<RequestDetails['lineChecks'][number]> = {}) {
        return {
            lineNumber,
            productId: 4,
            productName: 'Hair Color 1N',
            productMatchStatus: 'MATCHED' as const,
            listPrice: '245.0000',
            discountPct: '0.00',
            expectedUnitPrice: '245.0000',
            priceStatus: 'MATCH' as const,
            shipperSize: 3,
            suggestedQuantity: null,
            quantityStatus: 'FULL_SHIPPERS' as const,
            productUom: 'pieces',
            unitStatus: 'MATCH' as const,
            expectedTaxRate: '18.00',
            taxStatus: 'MATCH' as const,
            issues: [] as RequestDetails['lineChecks'][number]['issues'],
            keptIssues: [] as RequestDetails['lineChecks'][number]['keptIssues'],
            checkedAt: '2026-10-09T10:00:00+00:00',
            ...changes,
        };
    }

    it('reviews one AI suggestion, searches another product and applies selected mappings together', async () => {
        const original = fixture({
            lineChecks: [
                check(1, { productId: null, productMatchStatus: 'NOT_SUPPLIED', issues: ['NOT_SUPPLIED'] }),
                check(2, { productId: null, productMatchStatus: 'NOT_SUPPLIED', issues: ['NOT_SUPPLIED'] }),
            ],
        });
        vi.mocked(getRequest).mockResolvedValue(original);
        vi.mocked(suggestRequestProducts).mockResolvedValue({
            lines: [
                {
                    lineNumber: 1,
                    sourceLineNumber: '1.1',
                    productCode: 'HC-1N',
                    description: 'Hair Color',
                    issue: 'NOT_SUPPLIED',
                    product: { id: 11, sku: 'HAIR-1', name: 'Hair product', imageUrl: null, reason: '' },
                },
                {
                    lineNumber: 2,
                    sourceLineNumber: null,
                    productCode: 'DEV-20',
                    description: 'Developer',
                    issue: 'NOT_SUPPLIED',
                    product: null,
                },
            ],
        });
        vi.mocked(listProducts).mockResolvedValue({
            items: [
                {
                    id: 12,
                    sku: 'DEV-20L',
                    name: 'Developer 20 vol',
                    uom: 'L',
                    shipperSize: 5,
                    listPrice: '300',
                    taxRate: '18',
                    updatedAt: '2026-10-09T09:00:00+00:00',
                },
            ],
            page: 1,
            pageSize: 20,
            total: 1,
            totalPages: 1,
        });
        vi.mocked(applyProductMatches).mockResolvedValue(fixture({ lineChecks: [check(1), check(2)] }));
        const user = userEvent.setup();
        renderReview();
        await user.click(await screen.findByRole('button', { name: 'Find product matches' }));
        const dialog = await screen.findByRole('dialog', { name: 'Product match suggestions' });
        expect(suggestRequestProducts).toHaveBeenCalledWith('REQ-7K9M2X8P4Q6D');
        expect(within(dialog).getByRole('button', { name: 'Apply 1 match' })).toBeEnabled();
        await user.click(within(dialog).getByRole('button', { name: 'Search products' }));
        await user.click(await within(dialog).findByRole('button', { name: /Developer 20 vol/ }));
        await user.click(within(dialog).getByRole('button', { name: 'Apply 2 matches' }));
        await waitFor(() =>
            expect(applyProductMatches).toHaveBeenCalledWith('REQ-7K9M2X8P4Q6D', {
                matches: [
                    {
                        lineNumber: 1,
                        productId: 11,
                        expectedProductCode: 'HC-1N',
                        expectedDescription: 'Hair Color',
                        expectedProductSku: 'HAIR-1',
                        expectedProductName: 'Hair product',
                    },
                    {
                        lineNumber: 2,
                        productId: 12,
                        expectedProductCode: 'DEV-20',
                        expectedDescription: 'Developer',
                        expectedProductSku: 'DEV-20L',
                        expectedProductName: 'Developer 20 vol',
                    },
                ],
            }),
        );
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Product match suggestions' })).toBeNull());
    });

    it('applies only checked suggestions and leaves other lines unresolved', async () => {
        vi.mocked(getRequest).mockResolvedValue(
            fixture({
                lineChecks: [
                    check(1, { productId: null, productMatchStatus: 'NOT_SUPPLIED', issues: ['NOT_SUPPLIED'] }),
                    check(2, { productId: null, productMatchStatus: 'NOT_SUPPLIED', issues: ['NOT_SUPPLIED'] }),
                ],
            }),
        );
        vi.mocked(suggestRequestProducts).mockResolvedValue({
            lines: [
                {
                    lineNumber: 1,
                    sourceLineNumber: null,
                    productCode: 'HC-1N',
                    description: 'Hair Color',
                    issue: 'NOT_SUPPLIED',
                    product: { id: 11, sku: 'HAIR-1', name: 'Hair product', imageUrl: null, reason: '' },
                },
                {
                    lineNumber: 2,
                    sourceLineNumber: null,
                    productCode: 'DEV-20',
                    description: 'Developer',
                    issue: 'NOT_SUPPLIED',
                    product: { id: 12, sku: 'DEV-20L', name: 'Developer 20 vol', imageUrl: null, reason: '' },
                },
            ],
        });
        vi.mocked(applyProductMatches).mockResolvedValue(
            fixture({
                lineChecks: [
                    check(1),
                    check(2, { productId: null, productMatchStatus: 'NOT_SUPPLIED', issues: ['NOT_SUPPLIED'] }),
                ],
            }),
        );
        const user = userEvent.setup();
        renderReview();
        await user.click(await screen.findByRole('button', { name: 'Find product matches' }));
        const dialog = await screen.findByRole('dialog', { name: 'Product match suggestions' });
        await user.click(within(dialog).getByRole('checkbox', { name: 'Select match for PO line 2' }));
        await user.click(within(dialog).getByRole('button', { name: 'Apply 1 match' }));
        await waitFor(() =>
            expect(applyProductMatches).toHaveBeenCalledWith('REQ-7K9M2X8P4Q6D', {
                matches: [
                    {
                        lineNumber: 1,
                        productId: 11,
                        expectedProductCode: 'HC-1N',
                        expectedDescription: 'Hair Color',
                        expectedProductSku: 'HAIR-1',
                        expectedProductName: 'Hair product',
                    },
                ],
            }),
        );
        expect(await screen.findByRole('button', { name: 'Find product matches' })).toBeVisible();
    });

    it('reloads the request when Accept finds blocking issues so the fresh flags show', async () => {
        const notSupplied = check(2, {
            productId: null,
            productName: null,
            productMatchStatus: 'NOT_SUPPLIED',
            listPrice: null,
            discountPct: null,
            expectedUnitPrice: null,
            priceStatus: 'NOT_CHECKED',
            shipperSize: null,
            quantityStatus: 'NOT_CHECKED',
            issues: ['NOT_SUPPLIED'],
        });
        vi.mocked(getRequest)
            .mockResolvedValueOnce(fixture({ lineChecks: [check(1), check(2)] }))
            .mockResolvedValue(fixture({ lineChecks: [check(1), notSupplied] }));
        vi.mocked(acceptRequest).mockRejectedValueOnce(
            new ApiError({
                kind: ApiErrorKind.Http,
                service: 'po-automation',
                status: 422,
                code: 'requests.unresolved_issues',
                detail: 'Resolve the 1 blocking issue(s) before accepting this PO.',
            }),
        );
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });
        expect(screen.queryByText('Not supplied')).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Accept' }));

        expect(await screen.findByText('Not supplied')).toBeInTheDocument();
        expect(getRequest).toHaveBeenCalledTimes(2);
        expect(screen.getByText('Resolve the 1 blocking issue(s) before accepting this PO.')).toBeInTheDocument();
    });

    it.each([false, true])(
        'confirms and records the displayed conversion (quote basis needs verification: %s)',
        async (requiresPriceBasisConfirmation) => {
            const conversion = {
                productId: 1,
                alternateUnit: 'Carton',
                standardUnit: 'Tube',
                factor: '20',
                sourceQuantity: '2',
                sourceUnitPrice: '8400',
                quantity: '40',
                unitPrice: '420',
                requiresPriceBasisConfirmation,
            };
            const base = fixture();
            const items = base.po.items.map((item) =>
                item.lineNumber === 1
                    ? {
                          ...item,
                          uom: 'Carton',
                          quantity: '2',
                          unitPrice: '8400',
                          lineAmount: requiresPriceBasisConfirmation ? null : '16800',
                      }
                    : item,
            );
            vi.mocked(getRequest).mockResolvedValue(
                fixture({
                    po: { ...base.po, items },
                    lineChecks: [
                        check(1, {
                            productUom: 'Tube',
                            shipperSize: 20,
                            unitStatus: 'MISMATCH',
                            issues: ['UNIT_MISMATCH'],
                            unitConversion: conversion,
                            priceStatus: 'NOT_CHECKED',
                            quantityStatus: 'NOT_CHECKED',
                        }),
                        check(2, { shipperSize: 1 }),
                    ],
                }),
            );
            vi.mocked(resolveLine).mockResolvedValue(
                fixture({
                    po: {
                        ...base.po,
                        items: [{ ...items[0], uom: 'Tube', quantity: '40', unitPrice: '420' }, ...items.slice(1)],
                    },
                    lineChecks: [check(1, { productUom: 'Tube', shipperSize: 20 }), check(2, { shipperSize: 1 })],
                    resolutions: [
                        {
                            id: 4,
                            lineNumber: 1,
                            issue: 'UNIT_MISMATCH',
                            action: 'CONFIRM_CONVERSION',
                            field: null,
                            oldValue: null,
                            newValue: null,
                            note: null,
                            createdAt: '2026-10-09T12:00:00Z',
                            unitConversion: conversion,
                        },
                    ],
                }),
            );
            const user = userEvent.setup();
            renderReview();

            const summary = await screen.findByRole('status', { name: 'Product checks' });
            expect(summary).toHaveTextContent('1 blocking issue');
            expect(screen.getByRole('button', { name: 'Accept' })).toBeDisabled();
            expect(screen.getByText('Unit differs')).toBeInTheDocument();
            await user.click(screen.getByRole('button', { name: 'Show details for line 1' }));
            const details = screen.getByRole('region', { name: 'Details for line 1' });
            // Like every other issue: the checks list states the conversion, and a "Unit differs" row holds the actions.
            expect(within(details).getByRole('heading', { name: 'Product checks' })).toBeInTheDocument();
            expect(details).toHaveTextContent(
                'PO orders 2 cartons. 1 carton = 20 tubes, so that is 40 tubes at ₹420 each. Confirm the conversion, convert it yourself or remove the line.',
            );
            const row = within(details).getByRole('group', { name: 'Resolve Unit differs' });
            expect(
                within(row)
                    .getAllByRole('button')
                    .map((button) => button.textContent),
            ).toEqual(['Convert to 40 tubes', 'Remove line']);
            const confirm = within(row).getByRole('button', { name: 'Convert to 40 tubes' });
            if (requiresPriceBasisConfirmation) {
                expect(confirm).toBeDisabled();
                await user.click(within(row).getByRole('checkbox', { name: 'The quoted price is per carton.' }));
            }
            await user.click(confirm);
            expect(resolveLine).toHaveBeenCalledWith('REQ-7K9M2X8P4Q6D', 1, {
                action: 'CONFIRM_CONVERSION',
                issue: 'UNIT_MISMATCH',
                conversion,
                ...(requiresPriceBasisConfirmation ? { priceBasisConfirmed: true } : {}),
            });
            await user.click(await within(details).findByRole('button', { name: /^Resolutions/ }));
            expect(
                await within(details).findByText(
                    'Converted 2 cartons at ₹8,400 per carton to 40 tubes at ₹420 per tube.',
                ),
            ).toBeVisible();
            expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled();
        },
    );

    it('converts a unit we do not stock into our unit on the line, without changing the product', async () => {
        const base = fixture();
        const items = base.po.items.map((item) =>
            item.lineNumber === 1 ? { ...item, uom: 'Box', quantity: '3', unitPrice: '245', lineAmount: '735' } : item,
        );
        vi.mocked(getRequest).mockResolvedValue(
            fixture({
                po: { ...base.po, items },
                lineChecks: [
                    check(1, {
                        productId: 12,
                        productName: 'Hair Color Cream',
                        productUom: 'Tube',
                        unitStatus: 'MISMATCH',
                        issues: ['UNIT_MISMATCH'],
                        unitConversionProblem: 'MISSING_RULE',
                    }),
                ],
            }),
        );
        const stamp = '2026-10-30T10:00:00Z';
        vi.mocked(getProduct).mockResolvedValue({
            id: 12,
            sku: 'HC-1N',
            name: 'Hair Color Cream',
            uom: 'Tube',
            shipperSize: 10,
            listPrice: '12.2500',
            taxRate: '18.00',
            updatedAt: stamp,
            createdAt: stamp,
            discountSlabs: [],
            unitConversions: [{ alternateUnit: 'CS', factor: '20' }],
        });
        vi.mocked(updateProduct).mockClear();
        vi.mocked(resolveLine).mockResolvedValue(fixture());
        const user = userEvent.setup();
        renderReview();
        await user.click(await screen.findByRole('button', { name: 'Show details for line 1' }));
        const row = screen.getByRole('group', { name: 'Resolve Unit differs' });
        expect(
            within(row)
                .getAllByRole('button')
                .map((button) => button.textContent),
        ).toEqual(['Convert to our unit', 'Remove line']);
        await user.click(within(row).getByRole('button', { name: 'Convert to our unit' }));

        const dialog = await screen.findByRole('dialog', { name: 'Convert to our unit' });
        await user.type(await within(dialog).findByRole('textbox', { name: 'Quantity' }), '60');
        expect(within(dialog).getByRole('status')).toHaveTextContent(
            'Becomes 60 tubes at ₹12.25 each. Amount ₹735 unchanged.',
        );
        await user.type(within(dialog).getByRole('textbox', { name: 'Note' }), 'Customer box = 20 tubes');
        await user.click(within(dialog).getByRole('button', { name: 'Convert to our unit' }));
        await waitFor(() =>
            expect(resolveLine).toHaveBeenCalledWith('REQ-7K9M2X8P4Q6D', 1, {
                issue: 'UNIT_MISMATCH',
                action: 'CONVERT_TO_OUR_UNIT',
                note: 'Customer box = 20 tubes',
                targetUnit: 'Tube',
                targetQuantity: '60',
            }),
        );
        expect(updateProduct).not.toHaveBeenCalled();
    });

    it('offers no product link for a unit we do not stock and refreshes the preview when focus returns', async () => {
        const base = fixture();
        const items = base.po.items.map((item) => (item.lineNumber === 1 ? { ...item, uom: 'Box' } : item));
        vi.mocked(getRequest).mockResolvedValue(
            fixture({
                po: { ...base.po, items },
                lineChecks: [
                    check(1, {
                        productId: 12,
                        productUom: 'Tube',
                        unitStatus: 'MISMATCH',
                        issues: ['UNIT_MISMATCH'],
                        unitConversionProblem: 'MISSING_RULE',
                    }),
                ],
            }),
        );
        const user = userEvent.setup();
        renderReview();
        await user.click(await screen.findByRole('button', { name: 'Show details for line 1' }));
        const details = screen.getByRole('region', { name: 'Details for line 1' });
        expect(details).toHaveTextContent(
            "PO orders in Box, which isn't one of our units. Convert it to Tube or remove the line.",
        );
        const row = within(details).getByRole('group', { name: 'Resolve Unit differs' });
        expect(within(row).queryByRole('link')).not.toBeInTheDocument();
        expect(within(row).queryByRole('button', { name: /^Convert to \d/ })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Accept' })).toBeDisabled();

        vi.mocked(getRequest).mockResolvedValue(
            fixture({
                po: { ...base.po, items },
                lineChecks: [
                    check(1, {
                        productId: 12,
                        productUom: 'Tube',
                        unitStatus: 'MISMATCH',
                        issues: ['UNIT_MISMATCH'],
                        unitConversion: {
                            productId: 12,
                            alternateUnit: 'Box',
                            standardUnit: 'Tube',
                            factor: '20',
                            sourceQuantity: '3',
                            sourceUnitPrice: '245',
                            quantity: '60',
                            unitPrice: '12.25',
                            requiresPriceBasisConfirmation: false,
                        },
                    }),
                ],
            }),
        );
        try {
            act(() => focusManager.setFocused(false));
            act(() => focusManager.setFocused(true));
            expect(await screen.findByRole('button', { name: 'Convert to 60 tubes' })).toBeEnabled();
            expect(screen.getByRole('button', { name: 'Accept' })).toBeDisabled();
        } finally {
            act(() => focusManager.setFocused(undefined));
        }
    });

    it('offers a note only on decisions that override our data', async () => {
        vi.mocked(getRequest).mockResolvedValue(
            fixture({
                lineChecks: [
                    check(1, {
                        discountPct: '5.00',
                        expectedUnitPrice: '232.7500',
                        priceStatus: 'MISMATCH',
                        issues: ['PRICE_MISMATCH'],
                    }),
                    check(2),
                ],
            }),
        );
        vi.mocked(resolveLine).mockResolvedValue(fixture());
        const user = userEvent.setup();
        renderReview();
        await user.click(await screen.findByRole('button', { name: 'Show details for line 1' }));
        const actions = screen.getByRole('group', { name: 'Resolve Price mismatch' });

        await user.click(within(actions).getByRole('button', { name: 'Use our price' }));
        const ours = await screen.findByRole('dialog', { name: 'Use our price' });
        expect(within(ours).queryByRole('textbox')).not.toBeInTheDocument();
        await user.click(within(ours).getByRole('button', { name: 'Cancel' }));

        // A price can only be resolved to ours or the line removed; the customer's price is never kept.
        expect(
            within(actions)
                .getAllByRole('button')
                .map((button) => button.textContent),
        ).toEqual(['Use our price', 'Remove line']);

        await user.click(within(actions).getByRole('button', { name: 'Remove line' }));
        const remove = await screen.findByRole('dialog', { name: 'Remove line' });
        await user.type(within(remove).getByRole('textbox', { name: 'Note' }), 'Not agreed');
        await user.click(within(remove).getByRole('button', { name: 'Remove line' }));

        await waitFor(() =>
            expect(resolveLine).toHaveBeenCalledWith('REQ-7K9M2X8P4Q6D', 1, {
                issue: 'PRICE_MISMATCH',
                action: 'REMOVE_LINE',
                note: 'Not agreed',
            }),
        );
    });

    it('marks a line as verified only when every check passed', async () => {
        vi.mocked(getRequest).mockResolvedValue(
            fixture({
                lineChecks: [
                    check(1),
                    check(2, { priceStatus: 'MISMATCH', expectedUnitPrice: '250.0000', issues: ['PRICE_MISMATCH'] }),
                ],
            }),
        );
        renderReview();
        await screen.findByRole('button', { name: 'Show details for line 1' });

        const badges = screen.getAllByRole('img', {
            name: /^All checks passed: product, price, quantity, unit and GST/,
        });
        expect(badges).toHaveLength(1);
        const first = screen.getByRole('button', { name: 'Show details for line 1' }).closest('tr, [role="row"]');
        expect(first).toContainElement(badges[0]);
    });

    it('explains the expected format of a field in a tooltip, and not on self-explanatory fields', async () => {
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Purchase Order' });

        expect(screen.queryByRole('button', { name: 'More about PO Number' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'More about Customer Name' })).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Show details for line 1' }));
        fireEvent.pointerMove(document.body, { pointerType: 'mouse' });
        await user.hover(screen.getByRole('button', { name: 'More about Tax Rate (%)' }));
        const tip = await screen.findByRole('tooltip');
        expect(tip).toHaveTextContent('Enter the tax percentage.');
        expect(
            within(tip)
                .getAllByRole('listitem')
                .map((item) => item.textContent),
        ).toEqual(['5', '12', '18', '28']);
    });

    it('flags a line taxed at a different rate and offers our rate', async () => {
        const request = fixture({
            lineChecks: [
                check(1, { taxStatus: 'MISMATCH', expectedTaxRate: '18.00', issues: ['TAX_MISMATCH'] }),
                check(2),
            ],
        });
        request.po.items[0].taxRate = '12.0000';
        vi.mocked(getRequest).mockResolvedValue(request);
        const user = userEvent.setup();
        renderReview();
        await user.click(await screen.findByRole('button', { name: 'Show details for line 1' }));

        const details = screen.getByRole('region', { name: 'Details for line 1' });
        expect(
            within(details).getByText('PO says 12% GST. Our rate is 18%. Use our rate or remove the line.'),
        ).toBeInTheDocument();
        const actions = within(details).getByRole('group', { name: 'Resolve Tax mismatch' });
        expect(
            within(actions)
                .getAllByRole('button')
                .map((button) => button.textContent),
        ).toEqual(['Use our tax rate', 'Remove line']);
        // A line with an open tax issue is not verified.
        expect(screen.getAllByRole('img', { name: /^All checks passed:/ })).toHaveLength(1);
    });

    it('says what a resolved check was changed to and what the PO said', async () => {
        const entry = (
            id: number,
            issue: string,
            action: string,
            field: string,
            oldValue: string,
            newValue: string,
        ) => ({
            id,
            lineNumber: 1,
            issue,
            action,
            field,
            oldValue,
            newValue,
            note: null,
            createdAt: '2026-10-09T12:00:00Z',
        });
        vi.mocked(getRequest).mockResolvedValue(
            fixture({
                lineChecks: [check(1), check(2)],
                resolutions: [
                    entry(1, 'NOT_SUPPLIED', 'MAP_PRODUCT', 'product_code', 'X-1', 'HC-1'),
                    entry(2, 'PRICE_MISMATCH', 'USE_OUR_PRICE', 'unit_price', '260', '245'),
                    entry(3, 'NOT_FULL_SHIPPERS', 'APPLY_ROUNDED_QTY', 'quantity', '4', '3'),
                    entry(4, 'TAX_MISMATCH', 'USE_OUR_TAX_RATE', 'tax_rate', '12', '18'),
                ] as RequestDetails['resolutions'],
            }),
        );
        const user = userEvent.setup();
        renderReview();
        await user.click(await screen.findByRole('button', { name: 'Show details for line 1' }));
        const details = screen.getByRole('region', { name: 'Details for line 1' });
        expect(details).toHaveTextContent('Mapped by you to Hair Color 1N');
        expect(details).toHaveTextContent('Changed to our price ₹245 per pieces (PO said ₹260)');
        expect(details).toHaveTextContent('Rounded from 4 to 3 pieces (1 carton, 3 per carton)');
        expect(details).toHaveTextContent('Changed to our rate 18% (PO said 12%)');
    });

    it('shows a kept quantity only in the expanded line, as kept rather than failed', async () => {
        const request = fixture({
            lineChecks: [
                check(1, {
                    quantityStatus: 'BELOW_ONE_SHIPPER',
                    shipperSize: 50,
                    issues: ['BELOW_ONE_SHIPPER'],
                    keptIssues: ['BELOW_ONE_SHIPPER'],
                }),
                check(2),
            ],
        });
        vi.mocked(getRequest).mockResolvedValue(request);
        const user = userEvent.setup();
        renderReview();
        const row = (await screen.findByRole('button', { name: 'Show details for line 1' })).closest('tr')!;
        expect(row).not.toHaveTextContent(/Kept/);
        // Every line carries one status icon: here a warning for the kept quantity, a tick for the clean line.
        expect(
            within(row).getByRole('img', { name: 'Resolved: quantity kept as ordered, less than one carton' }),
        ).toBeInTheDocument();
        expect(screen.getAllByRole('img', { name: /^All checks passed:/ })).toHaveLength(1);
        await user.click(screen.getByRole('button', { name: 'Show details for line 1' }));
        const details = screen.getByRole('region', { name: 'Details for line 1' });
        const quantity = within(details).getByText('Quantity', { selector: 'strong' }).closest('li')!;
        expect(quantity).toHaveClass('is-kept');
        expect(quantity).toHaveTextContent('Kept as ordered: 3 pieces, less than one carton (50 per carton)');
        expect(within(details).queryByRole('group', { name: /^Resolve/ })).not.toBeInTheDocument();
    });

    it('reports a line without a unit as Unit missing and offers our unit', async () => {
        const request = fixture({
            lineChecks: [
                check(1, {
                    unitStatus: 'MISSING',
                    priceStatus: 'NOT_CHECKED',
                    quantityStatus: 'NOT_CHECKED',
                    taxStatus: 'NOT_CHECKED',
                    expectedUnitPrice: null,
                    issues: ['MISSING_UNIT'],
                }),
                check(2),
            ],
        });
        request.po.items[0].uom = null;
        vi.mocked(getRequest).mockResolvedValue(request);
        vi.mocked(resolveLine).mockResolvedValue(fixture());
        const user = userEvent.setup();
        renderReview();
        expect(await screen.findByText('Unit missing')).toBeInTheDocument();
        expect(screen.getByRole('img', { name: '1 issue to resolve' })).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Show details for line 1' }));
        const details = screen.getByRole('region', { name: 'Details for line 1' });
        expect(details).toHaveTextContent(
            'The PO has no unit. We sell this product in pieces. Use pieces, convert it or remove the line.',
        );
        const actions = within(details).getByRole('group', { name: 'Resolve Unit missing' });
        expect(
            within(actions)
                .getAllByRole('button')
                .map((button) => button.textContent),
        ).toEqual(['Use pieces', 'Convert to our unit', 'Remove line']);
        await user.click(within(actions).getByRole('button', { name: 'Use pieces' }));
        const dialog = await screen.findByRole('dialog', { name: 'Use pieces' });
        await user.click(within(dialog).getByRole('button', { name: 'Use pieces' }));
        await waitFor(() =>
            expect(resolveLine).toHaveBeenCalledWith('REQ-7K9M2X8P4Q6D', 1, {
                issue: 'MISSING_UNIT',
                action: 'USE_OUR_UNIT',
            }),
        );
    });

    it('shows the totals as incomplete until every line has a tax rate, and notes a different printed total', async () => {
        const request = fixture({ printedGrandTotal: '2000.00' });
        request.po.items[1].taxRate = null;
        vi.mocked(getRequest).mockResolvedValue(request);
        renderReview();

        const totals = await screen.findByLabelText('Order totals');
        expect(within(totals).getAllByText('Incomplete')).toHaveLength(3);
        expect(totals).toHaveTextContent('Totals appear when every line has a quantity, a unit price and a tax rate.');
        expect(within(totals).queryByText(/The PO shows/)).not.toBeInTheDocument();
    });

    it('calculates the totals from the lines and shows a different printed total next to them', async () => {
        vi.mocked(getRequest).mockResolvedValue(fixture({ printedGrandTotal: '2000.00' }));
        renderReview();

        const totals = await screen.findByLabelText('Order totals');
        expect(totals).toHaveTextContent('₹1,335');
        expect(totals).toHaveTextContent('₹240.30');
        expect(totals).toHaveTextContent('₹1,575.30');
        expect(within(totals).getByText('Calculated total')).toBeInTheDocument();
        const comparison = within(totals).getByRole('status');
        expect(comparison).toHaveTextContent('Total differs from the PO');
        expect(comparison).toHaveTextContent('PO total₹2,000');
        expect(comparison).toHaveTextContent('Difference₹424.70');
        expect(screen.queryByRole('textbox', { name: 'Grand Total' })).not.toBeInTheDocument();
    });

    it('summarises the flags and explains why a line was flagged', async () => {
        vi.mocked(getRequest).mockResolvedValue(
            fixture({
                lineChecks: [
                    check(1, {
                        discountPct: '5.00',
                        expectedUnitPrice: '232.7500',
                        priceStatus: 'MISMATCH',
                        shipperSize: 24,
                        quantityStatus: 'BELOW_ONE_SHIPPER',
                        issues: ['PRICE_MISMATCH', 'BELOW_ONE_SHIPPER'],
                    }),
                    check(2, {
                        productId: null,
                        productName: null,
                        productMatchStatus: 'NOT_SUPPLIED',
                        listPrice: null,
                        discountPct: null,
                        expectedUnitPrice: null,
                        priceStatus: 'NOT_CHECKED',
                        shipperSize: null,
                        quantityStatus: 'NOT_CHECKED',
                        issues: ['NOT_SUPPLIED'],
                    }),
                ],
            }),
        );
        const user = userEvent.setup();
        renderReview();

        const summary = await screen.findByRole('status', { name: 'Product checks' });
        expect(summary).toHaveTextContent('2 lines need attention.');
        expect(summary).toHaveTextContent('3 blocking issues');
        expect(screen.getByText('Price mismatch')).toBeInTheDocument();
        expect(screen.getByText('Less than one carton')).toBeInTheDocument();
        expect(screen.getByText('Not supplied')).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Show details for line 1' }));
        const first = within(screen.getByRole('region', { name: 'Details for line 1' })).getByRole('region', {
            name: 'Product checks',
        });
        // Only the checks that failed are listed, each with what the PO says and what we expect.
        expect(first).toHaveTextContent(
            'PO says ₹245, ₹12.25 above our price of ₹232.75 per pieces. Our price includes the 5% volume discount. Use our price or remove the line.',
        );
        expect(first).toHaveTextContent(
            '3 pieces is less than one carton (24 per carton). Round up to 24, keep it as ordered or remove the line.',
        );
        // Every check is listed: the unit passed, so it is a point with a tick rather than missing.
        expect(within(first).getByText('Unit').closest('li')).toHaveClass('is-pass');
        expect(within(first).getByText('Price').closest('li')).toHaveClass('is-fail');

        await user.click(screen.getByRole('button', { name: 'Show details for line 2' }));
        const second = within(screen.getByRole('region', { name: 'Details for line 2' })).getByRole('region', {
            name: 'Product checks',
        });
        expect(second).toHaveTextContent(
            "Code DEV-1 isn't in our catalogue. Map it to one of our products or remove the line.",
        );
        // With no product, the checks that need it are listed as not checked.
        expect(within(second).getByText('Product').closest('li')).toHaveClass('is-fail');
        expect(within(second).getByText('Price').closest('li')).toHaveClass('is-skip');
        expect(second).toHaveTextContent('Waiting for a product match');
    });

    it('suggests the rounded-down quantity for a line that is not in full shippers', async () => {
        vi.mocked(getRequest).mockResolvedValue(
            fixture({
                lineChecks: [
                    check(1, {
                        shipperSize: 2,
                        suggestedQuantity: '2.000',
                        quantityStatus: 'NOT_FULL_SHIPPERS',
                        issues: ['NOT_FULL_SHIPPERS'],
                    }),
                    check(2, { shipperSize: 2 }),
                ],
            }),
        );
        const user = userEvent.setup();
        renderReview();

        const summary = await screen.findByRole('status', { name: 'Product checks' });
        expect(summary).toHaveTextContent('1 line needs attention.');
        expect(summary).toHaveTextContent('1 blocking issue');
        expect(screen.getByRole('button', { name: 'Accept' })).toBeDisabled();
        expect(screen.getByText('Not full cartons')).toBeInTheDocument();
        // A line that passed every check carries no badge.
        expect(screen.queryByText('Checks passed')).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Show details for line 1' }));
        expect(screen.getByRole('region', { name: 'Product checks' })).toHaveTextContent(
            "3 pieces isn't full cartons (2 per carton). Nearest is 2 (1 carton). Round it, keep it as ordered or remove the line.",
        );
    });

    it('confirms when every line matches and asks to save edited lines', async () => {
        vi.mocked(getRequest).mockResolvedValue(fixture({ lineChecks: [check(1), check(2, { shipperSize: 2 })] }));
        const user = userEvent.setup();
        renderReview();

        // Nothing to report while every line is fine and nothing is edited.
        await screen.findByRole('button', { name: 'Show details for line 1' });
        expect(screen.queryByRole('status', { name: 'Product checks' })).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Show details for line 1' }));
        const checks = within(screen.getByRole('region', { name: 'Product checks' })).getAllByRole('listitem');
        expect(checks).toHaveLength(5);
        checks.forEach((entry) => expect(entry).toHaveClass('is-pass'));
        expect(checks[1]).toHaveTextContent('matches our price');
        const quantity = within(screen.getByRole('region', { name: 'Details for line 1' })).getByRole('textbox', {
            name: 'Quantity',
        });
        await user.clear(quantity);
        await user.type(quantity, '4');
        expect(await screen.findByRole('status', { name: 'Product checks' })).toHaveTextContent(
            'Save your changes to check the edited lines again.',
        );
    });

    it('shows flags without the summary once the request is decided', async () => {
        vi.mocked(getRequest).mockResolvedValue(
            fixture({
                status: 'ACCEPTED',
                purchaseOrderId: 35,
                lineChecks: [check(1, { priceStatus: 'MISMATCH', issues: ['PRICE_MISMATCH'] }), check(2)],
            }),
        );
        renderReview();
        expect(await screen.findByText('Price mismatch')).toBeInTheDocument();
        expect(screen.queryByRole('status', { name: 'Product checks' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Use our price' })).not.toBeInTheDocument();
    });

    it('resolves a flagged line with a recorded action and shows the history', async () => {
        const mismatch = check(1, {
            expectedUnitPrice: '232.7500',
            discountPct: '5.00',
            priceStatus: 'MISMATCH',
            issues: ['PRICE_MISMATCH'],
        });
        vi.mocked(getRequest).mockResolvedValue(fixture({ lineChecks: [mismatch, check(2)] }));
        const updated = fixture({ lineChecks: [check(1), check(2)] });
        updated.po.items[0] = { ...updated.po.items[0], unitPrice: '232.7500', lineAmount: '698.25' };
        updated.resolutions = [
            {
                id: 7,
                lineNumber: 1,
                issue: 'PRICE_MISMATCH',
                action: 'USE_OUR_PRICE',
                field: 'unit_price',
                oldValue: '245',
                newValue: '232.75',
                note: null,
                createdAt: '2026-10-09T10:05:00+00:00',
            },
        ];
        vi.mocked(resolveLine).mockResolvedValue(updated);
        const user = userEvent.setup();
        renderReview();

        expect(await screen.findByRole('button', { name: 'Accept' })).toBeDisabled();
        await user.click(screen.getByRole('button', { name: 'Show details for line 1' }));
        const actions = screen.getByRole('group', { name: 'Resolve Price mismatch' });
        await user.click(within(actions).getByRole('button', { name: 'Use our price' }));

        const dialog = await screen.findByRole('dialog', { name: 'Use our price' });
        // The dialog names the line and shows the change the action makes.
        expect(dialog).toHaveTextContent('Line 1');
        expect(dialog).toHaveTextContent('Unit price ₹245 → ₹232.75');
        expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
        await user.click(within(dialog).getByRole('button', { name: 'Use our price' }));

        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Use our price' })).not.toBeInTheDocument());
        expect(resolveLine).toHaveBeenCalledWith('REQ-7K9M2X8P4Q6D', 1, {
            issue: 'PRICE_MISMATCH',
            action: 'USE_OUR_PRICE',
        });
        const details = screen.getByRole('region', { name: 'Details for line 1' });
        await user.click(within(details).getByRole('button', { name: /^Resolutions/ }));
        expect(within(details).getByText('Used our price: ₹245 → ₹232.75')).toBeInTheDocument();
        expect(screen.queryByRole('status', { name: 'Product checks' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled();
    });

    it('creates and links a product from an unmatched line', async () => {
        vi.mocked(getRequest).mockResolvedValue(
            fixture({
                lineChecks: [
                    check(1),
                    check(2, {
                        productId: null,
                        productName: null,
                        productMatchStatus: 'NOT_SUPPLIED',
                        issues: ['NOT_SUPPLIED'],
                    }),
                ],
            }),
        );
        vi.mocked(createLineProduct).mockResolvedValue(fixture({ lineChecks: [check(1), check(2)] }));
        const user = userEvent.setup();
        renderReview();

        await user.click(await screen.findByRole('button', { name: 'Show details for line 2' }));
        await user.click(screen.getByRole('button', { name: 'Create product' }));
        const dialog = await screen.findByRole('dialog', { name: 'New Product' });
        expect(within(dialog).getByLabelText('Product name')).toHaveValue('Developer');
        expect(dialog).toHaveTextContent('DEV-1');
        await user.type(within(dialog).getByLabelText('SKU'), 'NEW-DEV');
        await user.type(within(dialog).getByLabelText('Unit of measure'), 'pieces');
        await user.type(within(dialog).getByLabelText('Units per shipper'), '1');
        await user.type(within(dialog).getByLabelText('Unit Price'), '300');
        await user.type(within(dialog).getByLabelText('Tax rate (%)'), '18');
        await user.click(within(dialog).getByRole('button', { name: 'Save & link product' }));
        await waitFor(() =>
            expect(createLineProduct).toHaveBeenCalledWith(
                'REQ-7K9M2X8P4Q6D',
                2,
                expect.objectContaining({
                    issue: 'NOT_SUPPLIED',
                    expectedProductCode: 'DEV-1',
                    expectedDescription: 'Developer',
                    product: expect.objectContaining({ sku: 'NEW-DEV', name: 'Developer' }),
                }),
            ),
        );
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New Product' })).not.toBeInTheDocument());
    });

    it('maps a line to a product chosen from the product master', async () => {
        vi.mocked(getRequest).mockResolvedValue(
            fixture({
                lineChecks: [
                    check(1),
                    check(2, {
                        productId: null,
                        productName: null,
                        productMatchStatus: 'NOT_SUPPLIED',
                        priceStatus: 'NOT_CHECKED',
                        quantityStatus: 'NOT_CHECKED',
                        issues: ['NOT_SUPPLIED'],
                    }),
                ],
            }),
        );
        vi.mocked(listProducts).mockResolvedValue({
            items: [
                {
                    id: 12,
                    sku: 'DEV-20L',
                    name: 'Developer 20 vol',
                    uom: 'L',
                    shipperSize: 5,
                    listPrice: '300.0000',
                    taxRate: '18.00',
                    updatedAt: '2026-10-09T09:00:00+00:00',
                },
            ],
            page: 1,
            pageSize: 20,
            total: 1,
            totalPages: 1,
        });
        vi.mocked(resolveLine).mockResolvedValue(fixture({ lineChecks: [check(1), check(2)] }));
        const user = userEvent.setup();
        renderReview();

        await user.click(await screen.findByRole('button', { name: 'Show details for line 2' }));
        await user.click(screen.getByRole('button', { name: 'Map to existing product' }));
        const dialog = await screen.findByRole('dialog', { name: 'Map to existing product' });
        const confirm = within(dialog).getByRole('button', { name: 'Map to existing product' });
        expect(confirm).toBeDisabled();
        await user.click(await within(dialog).findByRole('radio', { name: /DEV-20L/ }));
        await user.click(confirm);

        await waitFor(() =>
            expect(resolveLine).toHaveBeenCalledWith('REQ-7K9M2X8P4Q6D', 2, {
                issue: 'NOT_SUPPLIED',
                action: 'MAP_PRODUCT',
                productId: 12,
            }),
        );
    });

    it('suggests ranked products without selecting or mapping until the reviewer confirms', async () => {
        vi.mocked(listProducts).mockResolvedValue({ items: [], page: 1, pageSize: 20, total: 0, totalPages: 0 });
        vi.mocked(getRequest).mockResolvedValue(
            fixture({
                lineChecks: [
                    check(1),
                    check(2, {
                        productId: null,
                        productName: null,
                        productMatchStatus: 'NOT_SUPPLIED',
                        issues: ['NOT_SUPPLIED'],
                    }),
                ],
            }),
        );
        let finish!: (value: Awaited<ReturnType<typeof suggestLineProducts>>) => void;
        vi.mocked(suggestLineProducts).mockImplementation(
            () =>
                new Promise((resolve) => {
                    finish = resolve;
                }),
        );
        vi.mocked(resolveLine).mockResolvedValue(fixture());
        const user = userEvent.setup();
        renderReview();
        await user.click(await screen.findByRole('button', { name: 'Show details for line 2' }));
        await user.click(screen.getByRole('button', { name: 'Map to existing product' }));
        const dialog = await screen.findByRole('dialog', { name: 'Map to existing product' });
        const confirm = within(dialog).getByRole('button', { name: 'Map to existing product' });
        await user.click(within(dialog).getByRole('button', { name: 'Auto Detect' }));
        expect(within(dialog).getByRole('button', { name: 'Finding matches…' })).toBeDisabled();
        expect(within(dialog).getByRole('searchbox')).toBeEnabled();
        expect(suggestLineProducts).toHaveBeenCalledWith('REQ-7K9M2X8P4Q6D', 2);
        await act(async () =>
            finish({
                suggestions: [
                    {
                        id: 12,
                        sku: 'DEV-20L',
                        name: 'Developer 20 vol',
                        imageUrl: null,
                        reason: 'Description and strength match.',
                    },
                    {
                        id: 13,
                        sku: 'DEV-30L',
                        name: 'Developer 30 vol',
                        imageUrl: null,
                        reason: 'Similar product, different strength. Verify before mapping.',
                    },
                ],
            }),
        );
        const results = await within(dialog).findByRole('region', { name: 'Suggested matches' });
        expect(within(results).getAllByRole('radio')[0]).toHaveAccessibleName(/1\. Developer 20 vol/);
        expect(results).toHaveTextContent('Description and strength match.');
        expect(confirm).toBeDisabled();
        expect(resolveLine).not.toHaveBeenCalled();
        await user.click(within(results).getAllByRole('radio')[0]);
        expect(confirm).toBeEnabled();
        expect(resolveLine).not.toHaveBeenCalled();
        await user.click(confirm);
        await waitFor(() =>
            expect(resolveLine).toHaveBeenCalledWith('REQ-7K9M2X8P4Q6D', 2, {
                issue: 'NOT_SUPPLIED',
                action: 'MAP_PRODUCT',
                productId: 12,
            }),
        );
    });

    it('allows retry and manual search after Auto Detect fails, and cancellation discards suggestions', async () => {
        vi.mocked(listProducts).mockResolvedValue({ items: [], page: 1, pageSize: 20, total: 0, totalPages: 0 });
        vi.mocked(getRequest).mockResolvedValue(
            fixture({
                lineChecks: [
                    check(1),
                    check(2, { productId: null, productMatchStatus: 'NOT_SUPPLIED', issues: ['NOT_SUPPLIED'] }),
                ],
            }),
        );
        vi.mocked(suggestLineProducts)
            .mockRejectedValueOnce(new Error('offline'))
            .mockResolvedValue({ suggestions: [] });
        const user = userEvent.setup();
        renderReview();
        await user.click(await screen.findByRole('button', { name: 'Show details for line 2' }));
        await user.click(screen.getByRole('button', { name: 'Map to existing product' }));
        let dialog = await screen.findByRole('dialog', { name: 'Map to existing product' });
        await user.click(within(dialog).getByRole('button', { name: 'Auto Detect' }));
        expect(await within(dialog).findByRole('alert')).toHaveTextContent('Auto Detect failed');
        await user.type(within(dialog).getByRole('searchbox'), 'Developer');
        expect(within(dialog).getByRole('searchbox')).toHaveValue('Developer');
        await user.click(within(dialog).getByRole('button', { name: 'Auto Detect' }));
        expect(
            await within(dialog).findByText('No reliable match found. Search for a product manually.'),
        ).toBeInTheDocument();
        await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
        expect(resolveLine).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Map to existing product' }));
        dialog = await screen.findByRole('dialog', { name: 'Map to existing product' });
        expect(within(dialog).queryByRole('region', { name: 'Suggested matches' })).not.toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: 'Map to existing product' })).toBeDisabled();
    });

    it('locks the checked fields of a flagged line and removes it only through the recorded action', async () => {
        vi.mocked(getRequest).mockResolvedValue(
            fixture({
                lineChecks: [
                    check(1),
                    check(2, { productMatchStatus: 'NOT_SUPPLIED', issues: ['NOT_SUPPLIED'], productId: null }),
                ],
            }),
        );
        const user = userEvent.setup();
        renderReview();

        expect(await screen.findByRole('status', { name: 'Product checks' })).toHaveTextContent(
            'Resolve the blocking issues before accepting this PO.',
        );
        expect(screen.getByRole('button', { name: 'Remove line 1' })).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Show details for line 2' }));
        const details = screen.getByRole('region', { name: 'Details for line 2' });
        for (const name of ['Product Code', 'Quantity', 'Unit Price']) {
            expect(within(details).getByRole('textbox', { name })).toHaveAttribute('readonly');
        }
        expect(within(details).getByRole('textbox', { name: 'Product Description' })).not.toHaveAttribute('readonly');
        expect(within(details).getByRole('button', { name: 'Remove line' })).toBeEnabled();

        // The bin is on every line; on a flagged line it opens the recorded Remove line action with its note.
        vi.mocked(resolveLine).mockResolvedValue(fixture());
        await user.click(screen.getByRole('button', { name: 'Remove line 2' }));
        const dialog = await screen.findByRole('dialog', { name: 'Remove line' });
        await user.type(within(dialog).getByRole('textbox', { name: 'Note' }), 'Not our product');
        await user.click(within(dialog).getByRole('button', { name: 'Remove line' }));
        await waitFor(() =>
            expect(resolveLine).toHaveBeenCalledWith('REQ-7K9M2X8P4Q6D', 2, {
                issue: 'NOT_SUPPLIED',
                action: 'REMOVE_LINE',
                note: 'Not our product',
            }),
        );
    });

    it('asks to save unsaved edits before a line can be resolved', async () => {
        vi.mocked(getRequest).mockResolvedValue(
            fixture({
                lineChecks: [
                    check(1, { quantityStatus: 'NOT_FULL_SHIPPERS', issues: ['NOT_FULL_SHIPPERS'] }),
                    check(2),
                ],
            }),
        );
        const user = userEvent.setup();
        renderReview();

        await user.click(await screen.findByRole('button', { name: 'Show details for line 1' }));
        const details = screen.getByRole('region', { name: 'Details for line 1' });
        await user.type(within(details).getByRole('textbox', { name: 'Product Description' }), ' (new pack)');

        expect(within(details).getByRole('button', { name: 'Keep as ordered' })).toBeDisabled();
        expect(within(details).getByText('Save or discard your changes before resolving lines.')).toBeInTheDocument();
    });
});

describe('customer panel', () => {
    const newCustomer = { customer: null, shipToAddress: null, customerIssues: ['NEW_CUSTOMER' as const] };

    it('shows the linked customer and delivery address', async () => {
        renderReview();
        const panel = await screen.findByRole('region', { name: 'Customer' });
        expect(panel).toHaveTextContent('Velvet Roots');
        expect(panel).toHaveTextContent('Warehouse Two');
        expect(panel).toHaveTextContent('Peenya, Bengaluru');
        expect(within(panel).queryByRole('button')).not.toBeInTheDocument();
    });

    it('flags a new customer, blocks acceptance and creates the customer from the PO', async () => {
        vi.mocked(getRequest).mockResolvedValue(fixture(newCustomer));
        const resolved = fixture({
            resolutions: [
                {
                    id: 5,
                    lineNumber: null,
                    issue: 'NEW_CUSTOMER',
                    action: 'CREATE_CUSTOMER',
                    field: 'customer',
                    oldValue: null,
                    newValue: 'Velvet Roots',
                    note: null,
                    createdAt: '2026-10-09T10:05:00+00:00',
                },
            ],
        });
        vi.mocked(resolveCustomer).mockResolvedValue(resolved);
        const user = userEvent.setup();
        renderReview();

        const panel = await screen.findByRole('region', { name: 'Customer' });
        expect(panel).toHaveTextContent('New customer');
        expect(panel).toHaveTextContent('Velvet Roots');
        // Until the customer is linked the address is not checked, and the PO's address is shown for reference.
        expect(panel).not.toHaveTextContent('Not checked');
        expect(panel).toHaveTextContent('Link the customer to check this delivery address.');
        expect(panel).not.toHaveTextContent('Waiting');
        expect(screen.getByRole('button', { name: 'Accept' })).toBeDisabled();

        await user.click(within(panel).getByRole('button', { name: 'Create new customer' }));
        const dialog = await screen.findByRole('dialog', { name: 'Create new customer' });
        // A summary of the customer that will be created, instead of a sentence.
        expect(dialog).toHaveTextContent('CustomerVelvet Roots');
        expect(dialog).toHaveTextContent('Delivery address');
        await user.click(within(dialog).getByRole('button', { name: 'Create new customer' }));

        await waitFor(() =>
            expect(resolveCustomer).toHaveBeenCalledWith('REQ-7K9M2X8P4Q6D', {
                issue: 'NEW_CUSTOMER',
                action: 'CREATE_CUSTOMER',
            }),
        );
        await user.click(await screen.findByRole('button', { name: /^Resolutions/ }));
        expect(await screen.findByText('Created customer Velvet Roots from the PO')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled();
    });

    it('links an existing customer chosen from the customer list', async () => {
        vi.mocked(getRequest).mockResolvedValue(fixture(newCustomer));
        vi.mocked(listCustomerMaster).mockResolvedValue({
            items: [
                {
                    id: 8,
                    name: 'Velvet Roots Beauty',
                    gstin: '27AABCV1234Z1Z5',
                    contactEmail: null,
                    addressCount: 1,
                    updatedAt: '2026-10-09T09:00:00+00:00',
                },
            ],
            page: 1,
            pageSize: 20,
            total: 1,
            totalPages: 1,
        });
        vi.mocked(resolveCustomer).mockResolvedValue(fixture());
        const user = userEvent.setup();
        renderReview();

        const panel = await screen.findByRole('region', { name: 'Customer' });
        await user.click(within(panel).getByRole('button', { name: 'Link to existing customer' }));
        const dialog = await screen.findByRole('dialog', { name: 'Link to existing customer' });
        const confirm = within(dialog).getByRole('button', { name: 'Link to existing customer' });
        expect(confirm).toBeDisabled();
        await user.click(await within(dialog).findByRole('radio', { name: /Velvet Roots Beauty/ }));
        await user.click(confirm);

        await waitFor(() =>
            expect(resolveCustomer).toHaveBeenCalledWith('REQ-7K9M2X8P4Q6D', {
                issue: 'NEW_CUSTOMER',
                action: 'LINK_CUSTOMER',
                customerId: 8,
            }),
        );
    });

    it('links one of the saved customer addresses', async () => {
        vi.mocked(getRequest).mockResolvedValue(fixture({ shipToAddress: null, customerIssues: ['NEW_ADDRESS'] }));
        vi.mocked(getCustomer).mockResolvedValue({
            id: 1,
            name: 'Velvet Roots',
            gstin: null,
            contactEmail: null,
            createdAt: '2026-10-09T09:00:00+00:00',
            updatedAt: '2026-10-09T09:00:00+00:00',
            addresses: [
                {
                    id: 31,
                    name: 'Depot',
                    address: 'Hosur Road',
                    city: null,
                    region: null,
                    postalCode: null,
                    isDefault: true,
                },
            ],
        });
        vi.mocked(resolveCustomer).mockResolvedValue(fixture());
        const user = userEvent.setup();
        renderReview();

        const panel = await screen.findByRole('region', { name: 'Customer' });
        expect(panel).toHaveTextContent('New delivery address');
        await user.click(within(panel).getByRole('button', { name: 'Link to existing address' }));
        const dialog = await screen.findByRole('dialog', { name: 'Link to existing address' });
        await user.click(await within(dialog).findByRole('radio', { name: /Depot/ }));
        await user.click(within(dialog).getByRole('button', { name: 'Link to existing address' }));

        await waitFor(() =>
            expect(resolveCustomer).toHaveBeenCalledWith('REQ-7K9M2X8P4Q6D', {
                issue: 'NEW_ADDRESS',
                action: 'LINK_ADDRESS',
                addressId: 31,
            }),
        );
    });
});
