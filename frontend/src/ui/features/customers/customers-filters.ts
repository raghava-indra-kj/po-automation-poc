export const CUSTOMERS_PAGE_SIZE = 20;
export const CUSTOMERS_SEARCH_DELAY_MS = 350;

export type CustomerListFilters = { page: number; search: string };

/** Accept only the backend-supported search and page parameters from bookmarked URLs. */
export function parseCustomerFilters(params: URLSearchParams): CustomerListFilters {
    const rawPage = params.get('page');
    const page =
        rawPage && /^[1-9]\d*$/.test(rawPage) && Number.isSafeInteger(Number(rawPage)) && Number(rawPage) <= 1_000_000
            ? Number(rawPage)
            : 1;
    return { page, search: (params.get('search') ?? '').trim().slice(0, 200) };
}

/** A changed search starts on page 1; unrelated query parameters remain intact. */
export function withCustomerFilters(current: URLSearchParams, changes: Partial<CustomerListFilters>): URLSearchParams {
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
    return next;
}
