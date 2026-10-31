import { describe, expect, it } from 'vitest';
import type { LineCheck } from '@/infra/api/po-automation/contracts/line-checks';
import { isLineLocked, openIssues, summarizeLineChecks } from './line-check-issues';

function check(changes: Partial<LineCheck> = {}): LineCheck {
    return {
        lineNumber: 1,
        productId: 1,
        productName: 'Product',
        productMatchStatus: 'MATCHED',
        listPrice: '850.0000',
        discountPct: '0.00',
        expectedUnitPrice: '850.0000',
        priceStatus: 'MATCH',
        shipperSize: 24,
        suggestedQuantity: null,
        quantityStatus: 'FULL_SHIPPERS',
        productUom: 'pieces',
        unitStatus: 'MATCH',
        issues: [],
        keptIssues: [],
        checkedAt: '2026-10-30T10:00:00Z',
        ...changes,
    };
}

describe('line check issues', () => {
    it('keeps a line editable when its only flag is a different unit', () => {
        expect(isLineLocked(check())).toBe(false);
        expect(isLineLocked(check({ unitStatus: 'MISMATCH', issues: ['UNIT_MISMATCH'] }))).toBe(false);
        expect(isLineLocked(check({ issues: ['UNIT_MISMATCH', 'NOT_FULL_SHIPPERS'] }))).toBe(true);
        expect(isLineLocked(undefined)).toBe(false);
    });

    it('counts a different unit as a warning', () => {
        expect(summarizeLineChecks([check({ unitStatus: 'MISMATCH', issues: ['UNIT_MISMATCH'] })])).toMatchObject({
            blocking: 0,
            warnings: 1,
        });
    });

    it('leaves out issues the reviewer kept as sent', () => {
        expect(openIssues(check())).toEqual([]);
        expect(openIssues(check({ issues: ['PRICE_MISMATCH', 'NOT_FULL_SHIPPERS'] }))).toEqual([
            'PRICE_MISMATCH',
            'NOT_FULL_SHIPPERS',
        ]);
        expect(
            openIssues(check({ issues: ['PRICE_MISMATCH', 'NOT_FULL_SHIPPERS'], keptIssues: ['PRICE_MISMATCH'] })),
        ).toEqual(['NOT_FULL_SHIPPERS']);
    });

    it('counts open product and price problems as blocking and shipper problems as warnings', () => {
        expect(
            summarizeLineChecks([
                check({ issues: ['PRICE_MISMATCH', 'NOT_FULL_SHIPPERS'] }),
                check({ lineNumber: 2, issues: ['NOT_SUPPLIED'] }),
                check({ lineNumber: 3, issues: ['BELOW_ONE_SHIPPER'] }),
                check({ lineNumber: 4, issues: ['PRICE_MISMATCH'], keptIssues: ['PRICE_MISMATCH'] }),
                check({ lineNumber: 5 }),
            ]),
        ).toEqual({ blocking: 2, warnings: 2, kept: 1, linesWithIssues: 3 });
        expect(summarizeLineChecks([])).toEqual({ blocking: 0, warnings: 0, kept: 0, linesWithIssues: 0 });
    });
});
