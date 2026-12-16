import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestDetails } from '@/infra/api/po-automation/contracts/requests';
import type { OrderDetails } from '@/infra/api/po-automation/contracts/orders';
import { acceptRequest, getRequest, listRequests } from '@/infra/api/po-automation/requests';
import { getOrder } from '@/infra/api/po-automation/orders';
import translations from '../../public/locales/en/common.json';
import { appRouteObjects } from './app-routes';

// This exercises the real route components and query invalidation without external network calls.
vi.mock('@/infra/api/po-automation/requests', () => ({
    listRequests: vi.fn(),
    getRequest: vi.fn(),
    checkRequestDuplicate: vi.fn().mockResolvedValue({ existingOrder: null }),
    saveRequest: vi.fn(),
    acceptRequest: vi.fn(),
    rejectRequest: vi.fn(),
}));
vi.mock('@/infra/api/po-automation/orders', () => ({ listOrders: vi.fn(), getOrder: vi.fn() }));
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
vi.mock('@/infra/api/po-automation/processing', () => ({
    listProcessingIssues: vi.fn().mockResolvedValue({ items: [], page: 1, pageSize: 20, total: 0 }),
    getProcessingJob: vi.fn(),
    retryProcessingJob: vi.fn(),
}));
vi.mock('@/infra/api/po-automation/demo', () => ({ resetDemo: vi.fn() }));
vi.mock('./features/requests/review/request-document-viewer', () => ({
    RequestDocumentViewer: () => <section aria-label="Original Document">PDF preview</section>,
}));

const i18n = i18next.createInstance();
const timestamp = '2026-10-09T10:24:00+00:00';
const request: RequestDetails = {
    contactSubmission: null,
    productImages: {},
    printedGrandTotal: null,
    id: 11,
    reference: 'REQ-7K9M2X8P4Q6D',
    status: 'PENDING_REVIEW',
    document: {
        id: 21,
        source: 'UPLOAD',
        originalFilename: 'purchase.pdf',
        mimeType: 'application/pdf',
        receivedAt: timestamp,
    },
    senderEmail: null,
    emailSubject: null,
    po: {
        poNumber: 'VRB-PO-1047',
        poDate: '2026-10-09',
        currency: 'INR',
        buyer: { name: 'Velvet Roots Beauty', address: null, gstin: null },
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
        ],
        totals: { subtotal: '735.00', taxAmount: '132.30', grandTotal: '867.30' },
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
    extractionWarnings: [],
    extraction: { jobId: 27, status: 'SUCCEEDED', attemptCount: 1, lastErrorCode: null, lastErrorMessage: null },
    rejectionReason: null,
    reviewedAt: null,
    purchaseOrderId: null,
    createdAt: timestamp,
    updatedAt: timestamp,
};

beforeAll(async () => {
    await i18n.init({
        lng: 'en',
        fallbackLng: 'en',
        defaultNS: 'common',
        resources: { en: { common: translations } },
        interpolation: { escapeValue: false },
    });
});

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listRequests).mockImplementation(async (query) => ({
        items:
            query?.status && query.status !== 'PENDING_REVIEW'
                ? []
                : [
                      {
                          id: 11,
                          reference: request.reference,
                          poNumber: request.po.poNumber,
                          poDate: request.po.poDate,
                          buyerName: request.po.buyer.name,
                          supplierName: request.po.supplier.name,
                          grandTotal: request.po.totals.grandTotal,
                          currency: request.po.currency,
                          status: 'PENDING_REVIEW',
                          source: 'UPLOAD',
                          documentId: 21,
                          originalFilename: 'purchase.pdf',
                          receivedAt: timestamp,
                          createdAt: timestamp,
                          itemCount: 1,
                      },
                  ],
        page: query?.page ?? 1,
        pageSize: query?.pageSize ?? 20,
        total: query?.status && query.status !== 'PENDING_REVIEW' ? 0 : 1,
        totalPages: query?.status && query.status !== 'PENDING_REVIEW' ? 0 : 1,
    }));
    vi.mocked(getRequest).mockResolvedValue(request);
    vi.mocked(acceptRequest).mockResolvedValue({
        requestId: 11,
        purchaseOrderId: 44,
        status: 'ACCEPTED',
        acceptedAt: timestamp,
    });
    const confirmed: OrderDetails = {
        contactSubmission: null,
        productImages: {},
        id: 44,
        sourceRequestId: 11,
        sourceRequestReference: request.reference,
        po: request.po,
        acceptedAt: timestamp,
        createdAt: timestamp,
        updatedAt: timestamp,
        resolutions: [],
        customer: null,
        shipToAddress: null,
        deliveryPlan: null,
    };
    vi.mocked(getOrder).mockResolvedValue(confirmed);
});

describe('release workflow across application routes', () => {
    it('navigates from a real Request row through acceptance to its read-only confirmed order', async () => {
        const user = userEvent.setup();
        const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
        const router = createMemoryRouter(appRouteObjects, { initialEntries: ['/requests'] });
        render(
            <I18nextProvider i18n={i18n}>
                <QueryClientProvider client={client}>
                    <RouterProvider router={router} />
                </QueryClientProvider>
            </I18nextProvider>,
        );

        await user.click(await screen.findByRole('link', { name: 'Velvet Roots Beauty' }));
        expect(await screen.findByRole('heading', { level: 1, name: 'Velvet Roots Beauty' })).toBeInTheDocument();
        expect(await screen.findByRole('button', { name: 'Accept' })).toBeEnabled();
        await user.click(screen.getByRole('button', { name: 'Accept' }));
        await waitFor(() => expect(acceptRequest).toHaveBeenCalledOnce());
        expect(await screen.findByRole('link', { name: 'View Request' })).toBeInTheDocument();
        await waitFor(() => expect(getOrder).toHaveBeenCalledWith(44));
        expect(router.state.location.pathname).toBe('/purchase-orders/44');
        expect(screen.getAllByText('₹735').length).toBeGreaterThan(0);
        expect(screen.queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Download PO' })).not.toBeInTheDocument();
    });
});
