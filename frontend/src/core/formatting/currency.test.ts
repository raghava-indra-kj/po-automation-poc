import { describe, expect, it } from 'vitest';
import { APP_CURRENCY, formatINRAmount } from './currency';

describe('fixed INR amounts', () => {
    it('uses Indian grouping for all monetary values, including zero and negative values', () => {
        expect(APP_CURRENCY).toBe('INR');
        expect(formatINRAmount('1234567.89')).toBe('₹12,34,567.89');
        expect(formatINRAmount('0')).toBe('₹0.00');
        expect(formatINRAmount('-123456.78')).toBe('-₹1,23,456.78');
        expect(formatINRAmount(null)).toBe('—');
    });

    it('rounds decimals without floating point loss and preserves unit price precision', () => {
        expect(formatINRAmount('9.995')).toBe('₹10.00');
        expect(formatINRAmount('-1.005')).toBe('-₹1.01');
        expect(formatINRAmount('245.1234', 4)).toBe('₹245.1234');
        expect(formatINRAmount('245.1200', 4)).toBe('₹245.12');
        expect(formatINRAmount('9999999999999999.99')).toBe('₹9,99,99,99,99,99,99,999.99');
    });
});
