import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import translations from '../../../../../public/locales/en/common.json';
import { checkRequestDuplicate } from '@/infra/api/po-automation/requests';
import { RequestDuplicateBanner } from './request-duplicate-banner';

vi.mock('@/infra/api/po-automation/requests', () => ({ checkRequestDuplicate: vi.fn() }));
const testI18n = i18next.createInstance();
const existing = { id: 9, poNumber: 'PO-1', customerName: 'Customer', acceptedAt: '2026-10-08T12:00:00Z' };
const empty = { existingOrder: null };
beforeAll(async () => {
    await testI18n.init({ lng: 'en', defaultNS: 'common', resources: { en: { common: translations } } });
});
beforeEach(() => {
    vi.mocked(checkRequestDuplicate).mockReset().mockResolvedValue(empty);
});
afterEach(() => {
    cleanup();
    focusManager.setFocused(undefined);
});

function renderBanner(customerName = 'Customer', poNumber = 'PO-1') {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    function view(customer: string, po: string, requestId = 'REQ-7K9M2X8P4Q6D') {
        return (
            <I18nextProvider i18n={testI18n}>
                <QueryClientProvider client={client}>
                    <MemoryRouter>
                        <RequestDuplicateBanner requestId={requestId} customerName={customer} poNumber={po} />
                    </MemoryRouter>
                </QueryClientProvider>
            </I18nextProvider>
        );
    }
    const result = render(view(customerName, poNumber));
    return {
        ...result,
        update: (customer: string, po: string, requestId?: string) => result.rerender(view(customer, po, requestId)),
    };
}

describe('live duplicate banner', () => {
    it('checks on opening and shows a compact warning with an existing order link', async () => {
        vi.mocked(checkRequestDuplicate).mockResolvedValue({ existingOrder: existing });
        renderBanner(' CUSTOMER ', ' po-1 ');
        const link = await screen.findByRole('link', { name: 'View Existing Order' });
        expect(link).toHaveAttribute('href', '/purchase-orders/9');
        expect(link).toHaveAttribute('target', '_blank');
        expect(link).toHaveAttribute('rel', 'noopener noreferrer');
        expect(checkRequestDuplicate).toHaveBeenCalledExactlyOnceWith(
            'REQ-7K9M2X8P4Q6D',
            { customerName: 'customer', poNumber: 'po-1' },
            expect.any(AbortSignal),
        );
    });

    it('hides the old match immediately and checks only the settled current fields', async () => {
        vi.mocked(checkRequestDuplicate).mockResolvedValueOnce({ existingOrder: existing });
        const { update } = renderBanner();
        await screen.findByRole('link', { name: 'View Existing Order' });
        update('New Customer', 'PO-1');
        expect(screen.queryByRole('link')).not.toBeInTheDocument();
        update('New Customer', 'PO-2');
        expect(checkRequestDuplicate).toHaveBeenCalledTimes(1);
        await waitFor(() => expect(checkRequestDuplicate).toHaveBeenCalledTimes(2));
        expect(checkRequestDuplicate).toHaveBeenLastCalledWith(
            'REQ-7K9M2X8P4Q6D',
            { customerName: 'new customer', poNumber: 'po-2' },
            expect.any(AbortSignal),
        );
        await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
    });

    it('cancels stale lookups and ignores a late match after draft values change', async () => {
        let resolveOld!: (value: { existingOrder: typeof existing }) => void;
        vi.mocked(checkRequestDuplicate).mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    resolveOld = resolve;
                }),
        );
        const { update } = renderBanner();
        await waitFor(() => expect(checkRequestDuplicate).toHaveBeenCalledTimes(1));
        const signal = vi.mocked(checkRequestDuplicate).mock.calls[0][2]!;
        update('Other Customer', 'OTHER');
        expect(signal.aborted).toBe(true);
        await act(async () => resolveOld({ existingOrder: existing }));
        expect(screen.queryByRole('link')).not.toBeInTheDocument();
        await waitFor(() => expect(checkRequestDuplicate).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
    });

    it('skips incomplete fields and removes warnings when fields are cleared', async () => {
        vi.mocked(checkRequestDuplicate).mockResolvedValue({ existingOrder: existing });
        const { update } = renderBanner('', 'PO-1');
        expect(checkRequestDuplicate).not.toHaveBeenCalled();
        update('Customer', 'PO-1');
        await screen.findByRole('link');
        update('Customer', ' ');
        expect(screen.queryByRole('link')).not.toBeInTheDocument();
        await act(async () => {
            await new Promise((resolve) => window.setTimeout(resolve, 550));
        });
        expect(checkRequestDuplicate).toHaveBeenCalledTimes(1);
    });

    it('shows a nonblocking failure notice with Retry and removes it after a successful retry', async () => {
        vi.mocked(checkRequestDuplicate).mockRejectedValueOnce(new Error('offline'));
        renderBanner();
        expect(await screen.findByRole('alert')).toHaveTextContent('Unable to Check for Duplicates');
        fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
        await waitFor(() => expect(checkRequestDuplicate).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    });

    it('refetches on returning to the tab to detect newly accepted orders', async () => {
        renderBanner();
        await waitFor(() => expect(checkRequestDuplicate).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
        vi.mocked(checkRequestDuplicate).mockResolvedValue({ existingOrder: existing });
        act(() => focusManager.setFocused(false));
        act(() => focusManager.setFocused(true));
        await screen.findByRole('link');
        expect(checkRequestDuplicate).toHaveBeenCalledTimes(2);
    });

    it('never carries a previous request match over to another request', async () => {
        vi.mocked(checkRequestDuplicate).mockResolvedValueOnce({ existingOrder: existing });
        const { update } = renderBanner();
        await screen.findByRole('link');
        update('Customer', 'PO-1', 'REQ-8K9M2X8P4Q6D');
        expect(screen.queryByRole('link')).not.toBeInTheDocument();
        await waitFor(() => expect(checkRequestDuplicate).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
    });
});
