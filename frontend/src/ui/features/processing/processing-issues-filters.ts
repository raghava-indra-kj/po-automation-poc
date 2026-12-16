import type { ProcessingQuery } from '@/infra/api/po-automation/contracts/processing';

export const PROCESSING_ISSUES_PAGE_SIZE = 20;

export type IssueStatusFilter = ProcessingQuery['status'];
export type IssueListFilters = { page: number; status: IssueStatusFilter };

/** URL-backed filters include only the values supported by the actual FastAPI issues endpoint. */
export function parseIssueFilters(params: URLSearchParams): IssueListFilters {
    const rawPage = params.get('page');
    const page =
        rawPage && /^[1-9]\d*$/.test(rawPage) && Number.isSafeInteger(Number(rawPage)) && Number(rawPage) <= 10_000
            ? Number(rawPage)
            : 1;
    const rawStatus = params.get('status');
    const status = rawStatus === 'FAILED' || rawStatus === 'RETRY_WAIT' ? rawStatus : undefined;
    return { page, status };
}

/** A changed filter starts on page 1; unrelated query parameters remain intact. */
export function withIssueFilters(current: URLSearchParams, changes: Partial<IssueListFilters>): URLSearchParams {
    const next = new URLSearchParams(current);
    if ('status' in changes) {
        if (changes.status) next.set('status', changes.status);
        else next.delete('status');
        next.delete('page');
    }
    if (changes.page !== undefined) {
        if (changes.page <= 1) next.delete('page');
        else next.set('page', String(changes.page));
    }
    return next;
}

export function getIssuePages(page: number, totalPages: number): number[] {
    if (totalPages <= 0) return [];
    const first = Math.max(1, Math.min(page - 2, totalPages - 4));
    const last = Math.min(totalPages, first + 4);
    return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}
