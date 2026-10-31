import type { LineCheck } from '@/infra/api/po-automation/contracts/line-checks';
import type { LineIssue } from '@/infra/api/po-automation/contracts/resolutions';

export type LineIssueSeverity = 'blocking' | 'warning';

/** Product and price problems block acceptance; shipper-size and unit problems are warnings. */
export const lineIssueSeverity: Record<LineIssue, LineIssueSeverity> = {
    PRICE_MISMATCH: 'blocking',
    MISSING_PO_PRICE: 'blocking',
    NOT_SUPPLIED: 'blocking',
    MISSING_CODE: 'blocking',
    NOT_FULL_SHIPPERS: 'warning',
    BELOW_ONE_SHIPPER: 'warning',
    UNIT_MISMATCH: 'warning',
};

/** Translation keys under `review.checks.flags`. */
export const lineIssueKey = {
    PRICE_MISMATCH: 'priceMismatch',
    MISSING_PO_PRICE: 'missingPoPrice',
    NOT_SUPPLIED: 'notSupplied',
    MISSING_CODE: 'missingCode',
    NOT_FULL_SHIPPERS: 'notFullShippers',
    BELOW_ONE_SHIPPER: 'belowOneShipper',
    UNIT_MISMATCH: 'unitMismatch',
} as const satisfies Record<LineIssue, string>;

/**
 * Whether the line's product code, quantity and price change only through resolution actions.
 * A line flagged only for its unit stays editable, so the reviewer can correct its unit and quantity.
 */
export function isLineLocked(check: LineCheck | undefined): boolean {
    return (check?.issues ?? []).some((issue) => issue !== 'UNIT_MISMATCH');
}

/** Issues still waiting for a reviewer decision. */
export function openIssues(check: LineCheck): LineIssue[] {
    return check.issues.filter((issue) => !check.keptIssues.includes(issue));
}

export function summarizeLineChecks(checks: LineCheck[]) {
    let blocking = 0;
    let warnings = 0;
    let kept = 0;
    let linesWithIssues = 0;
    for (const check of checks) {
        const open = openIssues(check);
        if (open.length) linesWithIssues += 1;
        kept += check.keptIssues.length;
        for (const issue of open) {
            if (lineIssueSeverity[issue] === 'blocking') blocking += 1;
            else warnings += 1;
        }
    }
    return { blocking, warnings, kept, linesWithIssues };
}
