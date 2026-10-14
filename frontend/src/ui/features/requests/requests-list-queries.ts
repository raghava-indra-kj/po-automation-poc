import { useQuery } from '@tanstack/react-query';
import { pickPOListFilters } from '@/infra/api/po-automation/contracts/list-filters';
import { listRequests } from '@/infra/api/po-automation/requests';
import type { RequestsQuery } from '@/infra/api/po-automation/contracts/requests';
import { poQueryKeys } from '@/ui/query/po-query-keys';
import { REQUESTS_PAGE_SIZE, type RequestListFilters } from './requests-filters';

// Refresh the lightweight list while documents are processed in the background.
const REQUESTS_REFRESH_INTERVAL_MS = 5_000;

/** One backend request supplies the current page; status changes naturally invalidate its query key. */
export function useRequestsList(filters: RequestListFilters) {
    const query: RequestsQuery = {
        ...pickPOListFilters(filters),
        page: filters.page,
        pageSize: filters.pageSize ?? REQUESTS_PAGE_SIZE,
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.source ? { source: filters.source } : {}),
        ...(filters.search ? { search: filters.search } : {}),
        ...(filters.sortBy ? { sortBy: filters.sortBy, sortDirection: filters.sortDirection } : {}),
    };

    return useQuery({
        queryKey: poQueryKeys.requests.list(query),
        queryFn: () => listRequests(query),
        refetchInterval: REQUESTS_REFRESH_INTERVAL_MS,
        refetchIntervalInBackground: false,
        refetchOnWindowFocus: true,
    });
}
