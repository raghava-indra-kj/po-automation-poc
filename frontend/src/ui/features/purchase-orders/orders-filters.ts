export const ORDERS_PAGE_SIZE = 20;
export const ORDERS_SEARCH_DELAY_MS = 350;
import {
    readPOListFilters,
    writePOListFilters,
    type POListFilters,
} from '@/infra/api/po-automation/contracts/list-filters';

export type OrderListFilters = { page: number; pageSize?: number; search: string } & Pick<
    OrdersQuery,
    'sortBy' | 'sortDirection'
> &
    POListFilters;

/** Accept only the backend-supported search and page parameters from bookmarked URLs. */
export function parseOrderListFilters(params: URLSearchParams): OrderListFilters {
    const rawPage = params.get('page');
    const validPage =
        rawPage && /^[1-9]\d*$/.test(rawPage) && Number.isSafeInteger(Number(rawPage)) && Number(rawPage) <= 1_000_000;
    const sortBy = orderSortColumnSchema.safeParse(params.get('sortBy'));

    return {
        ...readPOListFilters(params),
        ...([10, 50, 100].includes(Number(params.get('pageSize'))) ? { pageSize: Number(params.get('pageSize')) } : {}),
        page: validPage ? Number(rawPage) : 1,
        search: (params.get('search') ?? '').trim().slice(0, 200),
        ...(sortBy.success
            ? {
                  sortBy: sortBy.data,
                  sortDirection: params.get('sortDirection') === 'desc' ? ('desc' as const) : ('asc' as const),
              }
            : {}),
    };
}

/** Preserve unrelated URL parameters, resetting the page when the search changes. */
export function withOrderListFilters(current: URLSearchParams, changes: Partial<OrderListFilters>): URLSearchParams {
    const next = new URLSearchParams(current);

    if ('search' in changes) {
        const search = changes.search?.trim().slice(0, 200);
        if (search) next.set('search', search);
        else next.delete('search');
        next.delete('page');
    }

    if (changes.page !== undefined) {
        if (changes.page <= 1) next.delete('page');
        else next.set('page', String(changes.page));
    }

    if ('pageSize' in changes) {
        if (changes.pageSize && [10, 50, 100].includes(changes.pageSize))
            next.set('pageSize', String(changes.pageSize));
        else next.delete('pageSize');
        next.delete('page');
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

/** Keep page navigation compact while making the current page visible. */
export function getVisibleOrderPages(page: number, totalPages: number): number[] {
    if (totalPages <= 0) return [];
    const first = Math.max(1, Math.min(page - 2, totalPages - 4));
    const last = Math.min(totalPages, first + 4);
    return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}
import { orderSortColumnSchema, type OrdersQuery } from '@/infra/api/po-automation/contracts/orders';
