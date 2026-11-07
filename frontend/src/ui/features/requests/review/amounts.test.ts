import { describe, expect, it } from 'vitest';
import type { POItem } from '@/infra/api/po-automation/contracts/common';
import { calculateLineAmount, calculateTotals } from './amounts';

function line(quantity: string | null, unitPrice: string | null, taxRate: string | null): POItem {
    return {
        lineNumber: 1,
        productCode: 'HC-1N',
        description: 'Hair Color',
        hsnCode: null,
        quantity,
        uom: 'pieces',
        unitPrice,
        taxRate,
        lineAmount: null,
    };
}

describe('calculated amounts', () => {
    it('rounds each line half up to paise, like the server', () => {
        expect(calculateLineAmount('3', '33.335')).toBe('100.01');
        expect(calculateLineAmount('3.000', '245.1234')).toBe('735.37');
        expect(calculateLineAmount(null, '10')).toBeNull();
        expect(calculateLineAmount('2', 'abc')).toBeNull();
    });

    it('adds the rounded tax of each line at its own rate', () => {
        // 100.01 at 18% is 18.0018 -> 18.00; 50.00 at 5% is 2.50.
        expect(calculateTotals([line('3', '33.335', '18'), line('1', '50', '5')])).toEqual({
            subtotal: '150.01',
            taxAmount: '20.50',
            grandTotal: '170.51',
        });
    });

    it('is incomplete while any line lacks a quantity, a price or a tax rate', () => {
        expect(calculateTotals([line('1', '10', '18'), line('1', '10', null)])).toBeNull();
        expect(calculateTotals([line(null, '10', '18')])).toBeNull();
        expect(calculateTotals([])).toBeNull();
    });
});
