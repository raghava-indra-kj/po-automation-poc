import type { LineCheck } from '@/infra/api/po-automation/contracts/line-checks';

export type LineIssueSeverity = 'blocking' | 'warning';
export type LineIssue =
    'notSupplied' | 'missingCode' | 'priceMismatch' | 'missingPoPrice' | 'notFullShippers' | 'belowOneShipper';

/** Product and price problems block acceptance; shipper-size problems are warnings. */
export const lineIssueSeverity: Record<LineIssue, LineIssueSeverity> = {
    notSupplied: 'blocking',
    missingCode: 'blocking',
    priceMismatch: 'blocking',
    missingPoPrice: 'blocking',
    notFullShippers: 'warning',
    belowOneShipper: 'warning',
};

export function lineCheckIssues(check: LineCheck): LineIssue[] {
    const issues: LineIssue[] = [];
    if (check.productMatchStatus === 'NOT_SUPPLIED') issues.push('notSupplied');
    if (check.productMatchStatus === 'MISSING_CODE') issues.push('missingCode');
    if (check.priceStatus === 'MISMATCH') issues.push('priceMismatch');
    if (check.priceStatus === 'MISSING_PO_PRICE') issues.push('missingPoPrice');
    if (check.quantityStatus === 'NOT_FULL_SHIPPERS') issues.push('notFullShippers');
    if (check.quantityStatus === 'BELOW_ONE_SHIPPER') issues.push('belowOneShipper');
    return issues;
}

export function summarizeLineChecks(checks: LineCheck[]) {
    let blocking = 0;
    let warnings = 0;
    let linesWithIssues = 0;
    for (const check of checks) {
        const issues = lineCheckIssues(check);
        if (issues.length) linesWithIssues += 1;
        for (const issue of issues) {
            if (lineIssueSeverity[issue] === 'blocking') blocking += 1;
            else warnings += 1;
        }
    }
    return { blocking, warnings, linesWithIssues };
}
