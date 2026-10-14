import type { RequestStatus, DocumentSource } from '@/infra/api/po-automation/contracts/common';
import { documentSourceSchema, requestStatusSchema } from '@/infra/api/po-automation/contracts/common';
import { requestSortColumnSchema, type RequestsQuery } from '@/infra/api/po-automation/contracts/requests';
import {
    readPOListFilters,
    writePOListFilters,
    type POListFilters,
} from '@/infra/api/po-automation/contracts/list-filters';

export const REQUESTS_PAGE_SIZE = 20;
export const REQUESTS_SEARCH_DELAY_MS = 350;

export type RequestListFilters = {
    page: number;
    pageSize?: number;
    search: string;
    status: RequestStatus | undefined;
    source: DocumentSource | undefined;
} & Pick<RequestsQuery, 'sortBy' | 'sortDirection'> &
    POListFilters;

/** Only supported backend filters are read from the URL; invalid values cannot reach the API. */
export function parseRequestListFilters(params: URLSearchParams): RequestListFilters {
    const rawPage = params.get('page');
    const page =
        rawPage && /^[1-9]\d*$/.test(rawPage) && Number.isSafeInteger(Number(rawPage)) && Number(rawPage) <= 1_000_000
            ? Number(rawPage)
            : 1;
    const parsedStatus = requestStatusSchema.safeParse(params.get('status'));
    const parsedSource = documentSourceSchema.safeParse(params.get('source'));
    const sortBy = requestSortColumnSchema.safeParse(params.get('sortBy'));

    return {
        ...readPOListFilters(params),
        page,
        ...([10, 50, 100].includes(Number(params.get('pageSize'))) ? { pageSize: Number(params.get('pageSize')) } : {}),
        search: (params.get('search') ?? '').trim().slice(0, 200),
        status: parsedStatus.success ? parsedStatus.data : undefined,
        source: parsedSource.success ? parsedSource.data : undefined,
        ...(sortBy.success
            ? {
                  sortBy: sortBy.data,
                  sortDirection: params.get('sortDirection') === 'desc' ? ('desc' as const) : ('asc' as const),
              }
            : {}),
    };
}

/** Keeps filters bookmarkable and resets pagination whenever the result set changes. */
export function withRequestListFilters(
    current: URLSearchParams,
    changes: Partial<RequestListFilters>,
): URLSearchParams {
    const next = new URLSearchParams(current);
    const hasFilterChange = 'search' in changes || 'status' in changes || 'source' in changes || 'pageSize' in changes;
    const page = hasFilterChange ? 1 : changes.page;

    if (page !== undefined) {
        if (page <= 1) next.delete('page');
        else next.set('page', String(page));
    }

    if ('search' in changes) {
        if (changes.search?.trim()) next.set('search', changes.search.trim().slice(0, 200));
        else next.delete('search');
    }
    if ('status' in changes) {
        if (changes.status) next.set('status', changes.status);
        else next.delete('status');
    }
    if ('source' in changes) {
        if (changes.source) next.set('source', changes.source);
        else next.delete('source');
    }
    if ('pageSize' in changes) {
        if (changes.pageSize && [10, 50, 100].includes(changes.pageSize))
            next.set('pageSize', String(changes.pageSize));
        else next.delete('pageSize');
    }
    if ('sortBy' in changes) {
        if (changes.sortBy) {
            next.set('sortBy', changes.sortBy);
            next.set('sortDirection', changes.sortDirection ?? 'asc');
        } else {
            next.delete('sortBy');
            next.delete('sortDirection');
        }
        next.delete('page');
    }
    writePOListFilters(next, changes);
    return next;
}

/** Page window is compact but keeps the current page visible in large result sets. */
export function getVisibleRequestPages(page: number, totalPages: number): number[] {
    if (totalPages <= 0) return [];
    const first = Math.max(1, Math.min(page - 2, totalPages - 4));
    const last = Math.min(totalPages, first + 4);
    return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}
