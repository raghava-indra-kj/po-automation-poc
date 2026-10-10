import { useQuery } from '@tanstack/react-query';
import { listRequests } from '@/infra/api/po-automation/requests';
import type { RequestsQuery } from '@/infra/api/po-automation/contracts/requests';
import { poQueryKeys } from '@/ui/query/po-query-keys';
import { REQUESTS_PAGE_SIZE, type RequestListFilters } from './requests-filters';

// Poll the lightweight list/count queries while the POC processes documents in the background.
// Query deduplication prevents the status count for the selected list from duplicating a request.
const REQUESTS_REFRESH_INTERVAL_MS = 20_000;

/** One backend request supplies the current page; status changes naturally invalidate its query key. */
export function useRequestsList(filters: RequestListFilters) {
    const query: RequestsQuery = {
        page: filters.page,
        pageSize: filters.pageSize ?? REQUESTS_PAGE_SIZE,
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.source ? { source: filters.source } : {}),
        ...(filters.search ? { search: filters.search } : {}),
    };

    return useQuery({
        queryKey: poQueryKeys.requests.list(query),
        queryFn: () => listRequests(query),
        refetchInterval: REQUESTS_REFRESH_INTERVAL_MS,
    });
}

/** Use real filtered pagination totals, not guessed counts or client-side counts of the current page. */
export function useRequestsCounts(filters: RequestListFilters) {
    const base: RequestsQuery = {
        page: 1,
        pageSize: 1,
        ...(filters.search ? { search: filters.search } : {}),
        ...(filters.source ? { source: filters.source } : {}),
    };
    const all = useQuery({
        queryKey: poQueryKeys.requests.list(base),
        queryFn: () => listRequests(base),
        refetchInterval: REQUESTS_REFRESH_INTERVAL_MS,
    });
    const reviewQuery = { ...base, status: 'PENDING_REVIEW' as const };
    const review = useQuery({
        queryKey: poQueryKeys.requests.list(reviewQuery),
        queryFn: () => listRequests(reviewQuery),
        refetchInterval: REQUESTS_REFRESH_INTERVAL_MS,
    });
    const processingQuery = { ...base, status: 'PROCESSING' as const };
    const processing = useQuery({
        queryKey: poQueryKeys.requests.list(processingQuery),
        queryFn: () => listRequests(processingQuery),
        refetchInterval: REQUESTS_REFRESH_INTERVAL_MS,
    });
    const failedQuery = { ...base, status: 'FAILED' as const };
    const failed = useQuery({
        queryKey: poQueryKeys.requests.list(failedQuery),
        queryFn: () => listRequests(failedQuery),
        refetchInterval: REQUESTS_REFRESH_INTERVAL_MS,
    });

    return {
        all: all.data?.total,
        review: review.data?.total,
        processing: processing.data?.total,
        failed: failed.data?.total,
    };
}
