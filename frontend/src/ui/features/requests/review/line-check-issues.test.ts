import { describe, expect, it } from 'vitest';
import type { LineCheck } from '@/infra/api/po-automation/contracts/line-checks';
import { lineCheckIssues, summarizeLineChecks } from './line-check-issues';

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
        checkedAt: '2026-10-30T10:00:00Z',
        ...changes,
    };
}

describe('line check issues', () => {
    it('lists each problem on a line', () => {
        expect(lineCheckIssues(check())).toEqual([]);
        expect(lineCheckIssues(check({ productMatchStatus: 'NOT_SUPPLIED', priceStatus: 'NOT_CHECKED' }))).toEqual([
            'notSupplied',
        ]);
        expect(lineCheckIssues(check({ productMatchStatus: 'MISSING_CODE' }))).toEqual(['missingCode']);
        expect(lineCheckIssues(check({ priceStatus: 'MISMATCH', quantityStatus: 'NOT_FULL_SHIPPERS' }))).toEqual([
            'priceMismatch',
            'notFullShippers',
        ]);
        expect(
            lineCheckIssues(check({ priceStatus: 'MISSING_PO_PRICE', quantityStatus: 'BELOW_ONE_SHIPPER' })),
        ).toEqual(['missingPoPrice', 'belowOneShipper']);
        // Lines without a quantity are not checked, which is not itself a flag.
        expect(lineCheckIssues(check({ priceStatus: 'NOT_CHECKED', quantityStatus: 'NOT_CHECKED' }))).toEqual([]);
    });

    it('counts product and price problems as blocking and shipper problems as warnings', () => {
        expect(
            summarizeLineChecks([
                check({ priceStatus: 'MISMATCH', quantityStatus: 'NOT_FULL_SHIPPERS' }),
                check({ lineNumber: 2, productMatchStatus: 'NOT_SUPPLIED' }),
                check({ lineNumber: 3, quantityStatus: 'BELOW_ONE_SHIPPER' }),
                check({ lineNumber: 4 }),
            ]),
        ).toEqual({ blocking: 2, warnings: 2, linesWithIssues: 3 });
        expect(summarizeLineChecks([])).toEqual({ blocking: 0, warnings: 0, linesWithIssues: 0 });
    });
});
