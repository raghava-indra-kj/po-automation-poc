import { describe, expect, it } from 'vitest';
import { formatOrderQuantity, formatOrderTaxRate, formatOrderUnitPrice } from './order-detail-format';

describe('read-only order item formatting', () => {
    it('keeps nonzero unit price precision up to the four supported decimal places', () => {
        expect(formatOrderUnitPrice('245.1234', 'INR')).toContain('245.1234');
        expect(formatOrderUnitPrice('245.0000', 'INR')).toContain('245.00');
        expect(formatOrderUnitPrice(null, 'INR')).toBe('—');
    });

    it('does not invent currency for unlabelled amounts', () => {
        expect(formatOrderUnitPrice('245.1234', null)).not.toContain('₹');
        expect(formatOrderUnitPrice('9007199254740993.1234', 'INR')).toBe('9007199254740993.1234 INR');
    });

    it('formats quantities and percentage-point tax rates without calculations', () => {
        expect(formatOrderQuantity('25.000')).toBe('25');
        expect(formatOrderQuantity('0.125')).toBe('0.125');
        expect(formatOrderQuantity(null)).toBe('—');
        expect(formatOrderTaxRate('18.0000')).toBe('18%');
        expect(formatOrderTaxRate(null)).toBe('—');
    });
});
