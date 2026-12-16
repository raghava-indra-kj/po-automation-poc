import { describe, expect, it } from 'vitest';
import { getIssuePages, parseIssueFilters, withIssueFilters } from './processing-issues-filters';

describe('processing issue URL filters', () => {
    it('accepts only backend-supported status values', () => {
        expect(parseIssueFilters(new URLSearchParams('status=FAILED&page=3'))).toEqual({ status: 'FAILED', page: 3 });
        expect(parseIssueFilters(new URLSearchParams('status=RETRY_WAIT'))).toEqual({ status: 'RETRY_WAIT', page: 1 });
        expect(parseIssueFilters(new URLSearchParams('status=RUNNING&page=0'))).toEqual({ status: undefined, page: 1 });
        expect(parseIssueFilters(new URLSearchParams('page=10001'))).toEqual({ status: undefined, page: 1 });
        expect(parseIssueFilters(new URLSearchParams('page=99999999999999999999'))).toEqual({
            status: undefined,
            page: 1,
        });
    });

    it('resets the page when changing a status and preserves unrelated parameters', () => {
        const updated = withIssueFilters(new URLSearchParams('page=8&status=FAILED&origin=sidebar'), {
            status: 'RETRY_WAIT',
        });
        expect(updated.get('status')).toBe('RETRY_WAIT');
        expect(updated.has('page')).toBe(false);
        expect(updated.get('origin')).toBe('sidebar');
        const reset = withIssueFilters(updated, { status: undefined });
        expect(reset.has('status')).toBe(false);
        expect(withIssueFilters(reset, { page: 5 }).get('page')).toBe('5');
    });

    it('shows compact page numbers including the current page', () => {
        expect(getIssuePages(1, 0)).toEqual([]);
        expect(getIssuePages(1, 2)).toEqual([1, 2]);
        expect(getIssuePages(7, 20)).toEqual([5, 6, 7, 8, 9]);
    });
});
