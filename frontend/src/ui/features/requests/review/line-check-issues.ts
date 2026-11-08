import type { LineCheck } from '@/infra/api/po-automation/contracts/line-checks';
import type { LineIssue } from '@/infra/api/po-automation/contracts/resolutions';

/** Translation keys under `review.checks.flags`. */
export const lineIssueKey = {
    PRICE_MISMATCH: 'priceMismatch',
    MISSING_PO_PRICE: 'missingPoPrice',
    NOT_SUPPLIED: 'notSupplied',
    MISSING_CODE: 'missingCode',
    NOT_FULL_SHIPPERS: 'notFullShippers',
    BELOW_ONE_SHIPPER: 'belowOneShipper',
    UNIT_MISMATCH: 'unitMismatch',
    MISSING_UNIT: 'missingUnit',
    TAX_MISMATCH: 'taxMismatch',
    MISSING_PO_TAX: 'missingPoTax',
} as const satisfies Record<LineIssue, string>;

/**
 * Whether the line's product code, quantity and price change only through resolution actions.
 * A line flagged only for its unit (different or missing) stays editable, so the reviewer can correct its unit.
 */
export function isLineLocked(check: LineCheck | undefined): boolean {
    return (check?.issues ?? []).some((issue) => issue !== 'UNIT_MISMATCH' && issue !== 'MISSING_UNIT');
}

/** Issues still waiting for a reviewer decision. */
export function openIssues(check: LineCheck): LineIssue[] {
    return check.issues.filter((issue) => !check.keptIssues.includes(issue));
}

export function summarizeLineChecks(checks: LineCheck[]) {
    let blocking = 0;
    let kept = 0;
    let linesWithIssues = 0;
    for (const check of checks) {
        const open = openIssues(check);
        if (open.length) linesWithIssues += 1;
        kept += check.keptIssues.length;
        blocking += open.length;
    }
    return { blocking, kept, linesWithIssues };
}
