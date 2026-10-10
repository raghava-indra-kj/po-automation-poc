import { describe, expect, it } from 'vitest';
import { getVisibleOrderPages, parseOrderListFilters, withOrderListFilters } from './orders-filters';

describe('Purchase Orders URL filters', () => {
    it('validates bookmarked sorting and resets the page when the sort changes', () => {
        expect(parseOrderListFilters(new URLSearchParams('sortBy=createdAt&sortDirection=desc'))).toMatchObject({
            sortBy: 'createdAt',
            sortDirection: 'desc',
        });
        expect(parseOrderListFilters(new URLSearchParams('sortBy=grandTotal&sortDirection=desc'))).toMatchObject({
            sortBy: 'grandTotal',
            sortDirection: 'desc',
        });
        expect(parseOrderListFilters(new URLSearchParams('sortBy=unsupported')).sortBy).toBeUndefined();
        const next = withOrderListFilters(new URLSearchParams('page=4&search=Hair'), {
            sortBy: 'poDate',
            sortDirection: 'asc',
        });
        expect(next.has('page')).toBe(false);
        expect(next.get('sortBy')).toBe('poDate');
        expect(next.get('search')).toBe('Hair');
        const cleared = withOrderListFilters(next, { sortBy: undefined });
        expect(cleared.has('sortBy')).toBe(false);
        expect(cleared.has('sortDirection')).toBe(false);
        expect(cleared.get('search')).toBe('Hair');
    });
    it('accepts only supported search and page parameters', () => {
        expect(parseOrderListFilters(new URLSearchParams('page=0&status=FAILED&sort=poDate'))).toEqual({
            page: 1,
            search: '',
        });
        expect(parseOrderListFilters(new URLSearchParams('page=999999999999'))).toEqual({ page: 1, search: '' });
        expect(parseOrderListFilters(new URLSearchParams('page=3&search=Hair'))).toEqual({ page: 3, search: 'Hair' });
    });

    it('resets pagination when searching while retaining unrelated URL parameters', () => {
        const params = new URLSearchParams('page=7&other=preserve');
        const searched = withOrderListFilters(params, { search: '  Hair color  ' });
        expect(searched.get('page')).toBeNull();
        expect(searched.get('search')).toBe('Hair color');
        expect(searched.get('other')).toBe('preserve');
        const cleared = withOrderListFilters(searched, { search: '  ' });
        expect(cleared.has('search')).toBe(false);
    });

    it('limits search text and supports explicit page navigation', () => {
        const params = new URLSearchParams('page=2');
        expect(withOrderListFilters(params, { search: 'x'.repeat(300) }).get('search')).toHaveLength(200);
        expect(withOrderListFilters(params, { page: 4 }).get('page')).toBe('4');
        expect(withOrderListFilters(params, { page: 1 }).has('page')).toBe(false);
    });

    it('keeps a compact page window around the current page', () => {
        expect(getVisibleOrderPages(1, 0)).toEqual([]);
        expect(getVisibleOrderPages(1, 2)).toEqual([1, 2]);
        expect(getVisibleOrderPages(5, 12)).toEqual([3, 4, 5, 6, 7]);
        expect(getVisibleOrderPages(12, 12)).toEqual([8, 9, 10, 11, 12]);
    });
    it('validates page size and returns to the first page when it changes', () => {
        expect(parseOrderListFilters(new URLSearchParams('pageSize=50')).pageSize).toBe(50);
        expect(parseOrderListFilters(new URLSearchParams('pageSize=9999')).pageSize).toBeUndefined();
        const next = withOrderListFilters(new URLSearchParams('page=8&search=Hair'), { pageSize: 10 });
        expect(next.get('page')).toBeNull();
        expect(next.get('pageSize')).toBe('10');
        expect(next.get('search')).toBe('Hair');
        expect(withOrderListFilters(next, { pageSize: 20 }).has('pageSize')).toBe(false);
    });
});
