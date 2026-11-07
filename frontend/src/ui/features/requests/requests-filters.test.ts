import { describe, expect, it } from 'vitest';
import { getVisibleRequestPages, parseRequestListFilters, withRequestListFilters } from './requests-filters';

describe('Requests URL filters', () => {
    it('validates bookmarked sorting and preserves request filters on sort changes', () => {
        expect(parseRequestListFilters(new URLSearchParams('sortBy=receivedAt&sortDirection=desc'))).toMatchObject({
            sortBy: 'receivedAt',
            sortDirection: 'desc',
        });
        expect(parseRequestListFilters(new URLSearchParams('sortBy=unsupported')).sortBy).toBeUndefined();
        const next = withRequestListFilters(new URLSearchParams('page=4&source=EMAIL&search=Hair'), {
            sortBy: 'grandTotal',
            sortDirection: 'desc',
        });
        expect(next.has('page')).toBe(false);
        expect(next.get('sortBy')).toBe('grandTotal');
        expect(next.get('source')).toBe('EMAIL');
        expect(next.get('search')).toBe('Hair');
    });
    it('defaults invalid pages and never passes unsupported statuses or sources to the backend', () => {
        expect(parseRequestListFilters(new URLSearchParams('page=0&status=UNCERTAIN&source=PERSONAL'))).toEqual({
            page: 1,
            search: '',
            status: undefined,
            source: undefined,
        });
        expect(parseRequestListFilters(new URLSearchParams('page=99999999999')).page).toBe(1);
        expect(parseRequestListFilters(new URLSearchParams('page=3&status=ACCEPTED&source=EMAIL'))).toMatchObject({
            page: 3,
            status: 'ACCEPTED',
            source: 'EMAIL',
        });
    });

    it('resets page on search, status or source changes without removing other unrelated search parameters', () => {
        const params = new URLSearchParams('page=7&source=EMAIL&search=Hair&other=preserve');
        const next = withRequestListFilters(params, { status: 'FAILED' });
        expect(next.get('page')).toBeNull();
        expect(next.get('source')).toBe('EMAIL');
        expect(next.get('status')).toBe('FAILED');
        expect(next.get('other')).toBe('preserve');
        expect(withRequestListFilters(next, { source: undefined }).has('source')).toBe(false);
    });

    it('trims long search strings, removes empty search and supports explicit page navigation', () => {
        const current = new URLSearchParams('page=2');
        const next = withRequestListFilters(current, { search: `  ${'a'.repeat(300)}  ` });
        expect(next.get('search')).toHaveLength(200);
        expect(next.has('page')).toBe(false);
        expect(withRequestListFilters(next, { page: 4 }).get('page')).toBe('4');
        expect(withRequestListFilters(next, { search: '  ' }).has('search')).toBe(false);
    });

    it('keeps pagination windows short and includes the selected page', () => {
        expect(getVisibleRequestPages(1, 0)).toEqual([]);
        expect(getVisibleRequestPages(1, 2)).toEqual([1, 2]);
        expect(getVisibleRequestPages(5, 12)).toEqual([3, 4, 5, 6, 7]);
        expect(getVisibleRequestPages(12, 12)).toEqual([8, 9, 10, 11, 12]);
    });
    it('validates page size and returns to the first page when it changes', () => {
        expect(parseRequestListFilters(new URLSearchParams('pageSize=50')).pageSize).toBe(50);
        expect(parseRequestListFilters(new URLSearchParams('pageSize=9999')).pageSize).toBeUndefined();
        const next = withRequestListFilters(new URLSearchParams('page=8&search=Hair'), { pageSize: 10 });
        expect(next.get('page')).toBeNull();
        expect(next.get('pageSize')).toBe('10');
        expect(next.get('search')).toBe('Hair');
        expect(withRequestListFilters(next, { pageSize: 20 }).has('pageSize')).toBe(false);
    });
});
