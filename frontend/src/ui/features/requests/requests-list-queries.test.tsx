import type { ReactNode } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listRequests } from '@/infra/api/po-automation/requests';
import { syncGmail } from '@/infra/api/po-automation/gmail';
import type { RequestList, RequestSummary } from '@/infra/api/po-automation/contracts/requests';
import { useGmailSync } from '../gmail/gmail-management-queries';
import { useRequestsList } from './requests-list-queries';
import { parseRequestListFilters } from './requests-filters';

vi.mock('@/infra/api/po-automation/requests', () => ({ listRequests: vi.fn() }));
vi.mock('@/infra/api/po-automation/gmail', () => ({ syncGmail: vi.fn() }));

const row: RequestSummary = {
    id: 1,
    reference: 'REQ-7K9M2X8P4Q6D',
    poNumber: null,
    poDate: null,
    buyerName: null,
    supplierName: null,
    grandTotal: null,
    currency: 'INR',
    status: 'PROCESSING',
    source: 'GMAIL',
    documentId: 1,
    originalFilename: 'order.pdf',
    receivedAt: '2026-10-11T07:57:18Z',
    createdAt: '2026-10-11T07:57:23Z',
    itemCount: 0,
};

function page(items: RequestSummary[]): RequestList {
    return { items, page: 1, pageSize: 20, total: items.length, totalPages: items.length ? 1 : 0 };
}

let client: QueryClient;
function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

async function advance(milliseconds: number) {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(milliseconds);
    });
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    focusManager.setFocused(true);
    client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    vi.mocked(listRequests).mockResolvedValue(page([]));
    vi.mocked(syncGmail).mockResolvedValue({
        runId: 1,
        status: 'SUCCEEDED',
        pagesFetched: 1,
        messagesDiscovered: 1,
        newMessages: 1,
        errorCode: null,
        errorMessage: null,
    });
});

afterEach(() => {
    cleanup();
    client.clear();
    focusManager.setFocused(undefined);
    vi.useRealTimers();
});

describe('Requests refresh during asynchronous email processing', () => {
    it('refreshes after sync, discovers a later request, updates its extracted fields, and stops on unmount', async () => {
        const filters = parseRequestListFilters(new URLSearchParams());
        const { result, unmount } = renderHook(() => ({ list: useRequestsList(filters), sync: useGmailSync() }), {
            wrapper: Wrapper,
        });
        await advance(1);
        expect(result.current.list.data?.total).toBe(0);
        const beforeSync = vi.mocked(listRequests).mock.calls.length;
        await act(async () => {
            await result.current.sync.mutateAsync();
        });
        await advance(1);
        expect(listRequests).toHaveBeenCalledTimes(beforeSync + 1);
        expect(result.current.list.data?.total).toBe(0);

        // The worker creates the request after the immediate post-sync refresh.
        vi.mocked(listRequests).mockResolvedValue(page([row]));
        await advance(5_000);
        expect(result.current.list.data?.items[0]?.status).toBe('PROCESSING');
        vi.mocked(listRequests).mockResolvedValue(
            page([{ ...row, status: 'PENDING_REVIEW', buyerName: 'Demo Customer' }]),
        );
        await advance(5_000);
        expect(result.current.list.data?.items[0]?.buyerName).toBe('Demo Customer');
        expect(result.current.list.data?.items[0]?.status).toBe('PENDING_REVIEW');

        unmount();
        const requestsBeforeUnmount = vi.mocked(listRequests).mock.calls.length;
        await advance(20_000);
        expect(listRequests).toHaveBeenCalledTimes(requestsBeforeUnmount);
    });

    it('does not overlap a slow request or poll an unfocused tab, and refreshes when focus returns', async () => {
        let finish!: (value: RequestList) => void;
        vi.mocked(listRequests).mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    finish = resolve;
                }),
        );
        const { result } = renderHook(() => useRequestsList(parseRequestListFilters(new URLSearchParams())), {
            wrapper: Wrapper,
        });
        await advance(15_000);
        expect(listRequests).toHaveBeenCalledTimes(1);
        await act(async () => {
            finish(page([row]));
        });
        await advance(1);
        expect(result.current.data?.total).toBe(1);

        act(() => focusManager.setFocused(false));
        const callsBeforeBlur = vi.mocked(listRequests).mock.calls.length;
        await advance(20_000);
        expect(listRequests).toHaveBeenCalledTimes(callsBeforeBlur);
        vi.mocked(listRequests).mockResolvedValue(page([{ ...row, status: 'PENDING_REVIEW' }]));
        act(() => focusManager.setFocused(true));
        await advance(1);
        expect(listRequests).toHaveBeenCalledTimes(callsBeforeBlur + 1);
        expect(result.current.data?.items[0]?.status).toBe('PENDING_REVIEW');
    });

    it('preserves filters and existing rows during a failed refresh, then recovers automatically', async () => {
        const filters = parseRequestListFilters(
            new URLSearchParams('status=PENDING_REVIEW&source=GMAIL&search=Demo&sortBy=receivedAt&sortDirection=desc'),
        );
        vi.mocked(listRequests).mockResolvedValue(
            page([{ ...row, status: 'PENDING_REVIEW', buyerName: 'Demo Customer' }]),
        );
        const { result } = renderHook(() => useRequestsList(filters), { wrapper: Wrapper });
        await advance(1);
        vi.mocked(listRequests).mockRejectedValueOnce(new Error('Temporary network failure'));
        await advance(5_000);
        expect(result.current.data?.items[0]?.buyerName).toBe('Demo Customer');
        expect(result.current.isError).toBe(true);
        await advance(5_000);
        expect(result.current.isError).toBe(false);
        for (const [query] of vi.mocked(listRequests).mock.calls) {
            expect(query).toEqual({
                page: 1,
                pageSize: 20,
                status: 'PENDING_REVIEW',
                source: 'GMAIL',
                search: 'Demo',
                sortBy: 'receivedAt',
                sortDirection: 'desc',
            });
        }
    });
});
