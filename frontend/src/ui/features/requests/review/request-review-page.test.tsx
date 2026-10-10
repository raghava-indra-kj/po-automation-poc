import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import translations from '../../../../../public/locales/en/common.json';
import type { RequestDetails } from '@/infra/api/po-automation/contracts/requests';
import { acceptRequest, getRequest, rejectRequest, saveRequest } from '@/infra/api/po-automation/requests';
import RequestReviewPage from '../pages/request-review-page';

vi.mock('@/infra/api/po-automation/requests', () => ({
    getRequest: vi.fn(),
    saveRequest: vi.fn(),
    acceptRequest: vi.fn(),
    rejectRequest: vi.fn(),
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
        id: 11,
        status: 'PENDING_REVIEW',
        document: {
            id: 21,
            source: 'GMAIL',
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
                    uom: null,
                    packSize: null,
                    unitPrice: '245.0000',
                    taxRate: null,
                    lineAmount: '735.00',
                },
                {
                    lineNumber: 2,
                    productCode: 'DEV-1',
                    description: 'Developer',
                    hsnCode: null,
                    quantity: '2.000',
                    uom: null,
                    packSize: null,
                    unitPrice: '300.0000',
                    taxRate: null,
                    lineAmount: '600.00',
                },
            ],
            totals: {
                subtotal: '1335.00',
                discountAmount: null,
                taxRate: null,
                taxAmount: null,
                grandTotal: '1335.00',
            },
            requestedDeliveryDate: null,
            deliveryInstructions: null,
            paymentTerms: null,
            notes: null,
        },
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

function renderReview() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const router = createMemoryRouter(
        [
            { path: '/requests', element: <p>Requests list reached</p> },
            { path: '/requests/:requestId', element: <RequestReviewPage /> },
            { path: '/purchase-orders/:orderId', element: <p>Confirmed order detail reached</p> },
        ],
        { initialEntries: ['/requests/11'] },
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

describe('request review workspace', () => {
    it('shows a PDF preview, grouped fields, actual warnings and disabled save while unchanged', async () => {
        renderReview();
        expect(await screen.findByRole('heading', { name: 'Extracted Purchase Order' })).toBeInTheDocument();
        expect(screen.getByTitle('Preview of purchase.pdf')).toHaveAttribute(
            'src',
            expect.stringMatching(/\/api\/v1\/requests\/11\/document$/),
        );
        expect(screen.getByRole('heading', { name: 'Buyer' })).toBeInTheDocument();
        expect(screen.getByText('Buyer address is missing.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Accept PO' })).toBeEnabled();
        expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled();
    });

    it('PATCHes only changed header fields and restores a clean snapshot after saving', async () => {
        vi.mocked(saveRequest).mockImplementation(async (_, patch) => {
            const current = fixture();
            return { ...current, po: { ...current.po, notes: patch.notes ?? null } };
        });
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Extracted Purchase Order' });
        fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: 'Please verify GST' } });
        await user.click(screen.getByRole('button', { name: 'Save Changes' }));
        await waitFor(() => expect(saveRequest).toHaveBeenCalledWith(11, { notes: 'Please verify GST' }));
        expect(await screen.findByText('Changes saved.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
    });

    it('sends all draft line items on line-item edits, not only the edited row', async () => {
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Extracted Purchase Order' });
        fireEvent.change(screen.getByRole('textbox', { name: 'Quantity' }), { target: { value: '9.000' } });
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
        await screen.findByRole('heading', { name: 'Extracted Purchase Order' });
        fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: 'Uncommitted change' } });
        await user.click(screen.getByRole('link', { name: 'Back to Requests' }));
        expect(await screen.findByRole('dialog', { name: 'Leave without saving?' })).toBeInTheDocument();
        expect(screen.queryByText('Requests list reached')).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Keep editing' }));
        expect(screen.getByRole('heading', { name: 'Extracted Purchase Order' })).toBeInTheDocument();
        await user.click(screen.getByRole('link', { name: 'Back to Requests' }));
        await user.click(screen.getByRole('button', { name: 'Discard and leave' }));
        expect(await screen.findByText('Requests list reached')).toBeInTheDocument();
    });

    it('does not imply Word documents have an inline browser preview', async () => {
        vi.mocked(getRequest).mockResolvedValue(
            fixture({
                document: {
                    ...fixture().document,
                    originalFilename: 'source.docx',
                    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                },
            }),
        );
        renderReview();
        expect(await screen.findByText('Inline preview is not available')).toBeInTheDocument();
        expect(screen.queryByTitle(/Preview of/)).not.toBeInTheDocument();
        expect(screen.getAllByText('Download original').length).toBeGreaterThan(0);
    });

    it('renders an accepted Request read-only with no Save button', async () => {
        vi.mocked(getRequest).mockResolvedValue(fixture({ status: 'ACCEPTED', purchaseOrderId: 35 }));
        renderReview();
        expect(await screen.findByText('This Request is no longer editable.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Save Changes' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Accept PO' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'View Purchase Order' })).toHaveAttribute(
            'href',
            '/purchase-orders/35',
        );
        expect(screen.getByRole('textbox', { name: 'Notes' })).toHaveAttribute('readonly');
    });
});

describe('Request decision workflow', () => {
    it('confirms and accepts a clean valid Request, then navigates to the returned confirmed PO', async () => {
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Extracted Purchase Order' });
        await user.click(screen.getByRole('button', { name: 'Accept PO' }));
        expect(await screen.findByRole('dialog', { name: 'Accept purchase order?' })).toBeInTheDocument();
        expect(acceptRequest).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Confirm acceptance' }));
        await waitFor(() => expect(acceptRequest).toHaveBeenCalledTimes(1));
        expect(acceptRequest).toHaveBeenCalledWith(11);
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
        await screen.findByRole('heading', { name: 'Extracted Purchase Order' });
        fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: 'Corrected detail' } });
        await user.click(screen.getByRole('button', { name: 'Accept PO' }));
        expect(screen.getByText(/Unsaved corrections will be saved before acceptance/)).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Confirm acceptance' }));
        await waitFor(() => expect(acceptRequest).toHaveBeenCalledTimes(1));
        expect(calls).toEqual(['save', 'accept']);
        expect(saveRequest).toHaveBeenCalledWith(11, { notes: 'Corrected detail' });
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
        await screen.findByRole('heading', { name: 'Extracted Purchase Order' });
        await user.click(screen.getByRole('button', { name: 'Accept PO' }));
        await user.click(screen.getByRole('button', { name: 'Confirm acceptance' }));
        await waitFor(() => expect(acceptRequest).toHaveBeenCalledTimes(1));
        expect(screen.getByRole('button', { name: 'Accepting…' })).toBeDisabled();
        await user.click(screen.getByRole('button', { name: 'Accepting…' }));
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
        await screen.findByRole('heading', { name: 'Extracted Purchase Order' });
        fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: 'Keep this edit' } });
        await user.click(screen.getByRole('button', { name: 'Accept PO' }));
        await user.click(screen.getByRole('button', { name: 'Confirm acceptance' }));
        expect(
            await screen.findByText('Changes could not be saved. The Request was not accepted.'),
        ).toBeInTheDocument();
        expect(acceptRequest).not.toHaveBeenCalled();
        expect(screen.getByRole('textbox', { name: 'Notes' })).toHaveValue('Keep this edit');
    });

    it('keeps the Request reviewable when backend acceptance fails', async () => {
        vi.mocked(acceptRequest).mockRejectedValue(new Error('acceptance failed'));
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Extracted Purchase Order' });
        await user.click(screen.getByRole('button', { name: 'Accept PO' }));
        await user.click(screen.getByRole('button', { name: 'Confirm acceptance' }));
        expect(await screen.findByText('Unable to accept the Request. Please try again.')).toBeInTheDocument();
        expect(screen.getByRole('dialog', { name: 'Accept purchase order?' })).toBeInTheDocument();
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
        await screen.findByRole('heading', { name: 'Extracted Purchase Order' });
        await user.click(screen.getByRole('button', { name: 'Accept PO' }));
        expect(screen.queryByRole('dialog', { name: 'Accept purchase order?' })).not.toBeInTheDocument();
        expect(acceptRequest).not.toHaveBeenCalled();
        expect(screen.getAllByText('This field is required before acceptance.').length).toBeGreaterThan(0);
        expect(screen.getByText('Enter a quantity greater than zero.')).toBeInTheDocument();
    });

    it('requires a meaningful rejection reason before invoking the API', async () => {
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Extracted Purchase Order' });
        await user.click(screen.getByRole('button', { name: 'Reject' }));
        expect(await screen.findByRole('dialog', { name: 'Reject this Request?' })).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Confirm rejection' }));
        expect(rejectRequest).not.toHaveBeenCalled();
        expect(screen.getByText('Enter a reason before rejecting the Request.')).toBeInTheDocument();
        await user.type(screen.getByRole('textbox', { name: 'Reason for rejection' }), '  Not our purchase order  ');
        await user.click(screen.getByRole('button', { name: 'Confirm rejection' }));
        await waitFor(() => expect(rejectRequest).toHaveBeenCalledTimes(1));
        expect(rejectRequest).toHaveBeenCalledWith(11, 'Not our purchase order');
        expect(saveRequest).not.toHaveBeenCalled();
        expect(await screen.findByText('Rejection reason: Incorrect PO')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
    });

    it('warns about unsaved corrections and discards them only after successful rejection', async () => {
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Extracted Purchase Order' });
        fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: 'Unsaved note' } });
        await user.click(screen.getByRole('button', { name: 'Reject' }));
        expect(await screen.findByText(/Rejecting will discard those edits/)).toBeInTheDocument();
        await user.type(screen.getByRole('textbox', { name: 'Reason for rejection' }), 'Wrong supplier');
        await user.click(screen.getByRole('button', { name: 'Confirm rejection' }));
        await screen.findByText('Rejection reason: Incorrect PO');
        expect(screen.getByRole('textbox', { name: 'Notes' })).toHaveValue('');
        expect(saveRequest).not.toHaveBeenCalled();
    });

    it('preserves unsaved edits and the rejection reason when rejection fails', async () => {
        vi.mocked(rejectRequest).mockRejectedValue(new Error('network unavailable'));
        const user = userEvent.setup();
        renderReview();
        await screen.findByRole('heading', { name: 'Extracted Purchase Order' });
        fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: 'Important correction' } });
        await user.click(screen.getByRole('button', { name: 'Reject' }));
        await user.type(screen.getByRole('textbox', { name: 'Reason for rejection' }), 'Invalid file');
        await user.click(screen.getByRole('button', { name: 'Confirm rejection' }));
        expect(
            await screen.findByText('Unable to reject the Request. Your reason has not been submitted.'),
        ).toBeInTheDocument();
        expect(screen.getByRole('textbox', { name: 'Notes' })).toHaveValue('Important correction');
        expect(screen.getByRole('textbox', { name: 'Reason for rejection' })).toHaveValue('Invalid file');
    });

    it('provides no decision actions for rejected Requests', async () => {
        vi.mocked(getRequest).mockResolvedValue(fixture({ status: 'REJECTED', rejectionReason: 'Wrong PO' }));
        renderReview();
        expect(await screen.findByText('Rejection reason: Wrong PO')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Accept PO' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
    });
});
