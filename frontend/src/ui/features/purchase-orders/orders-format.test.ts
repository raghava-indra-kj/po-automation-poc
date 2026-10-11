import { describe, expect, it } from 'vitest';
import { formatAcceptedAt, formatOrderAmount, formatOrderDate } from './orders-format';

describe('Purchase Orders display formatting', () => {
    it('always uses INR and leaves missing amounts empty', () => {
        expect(formatOrderAmount('85384.80')).toContain('85,384.80');
        expect(formatOrderAmount('85384.80')).toContain('₹');
        expect(formatOrderAmount('85384.80')).toBe('₹85,384.80');
        expect(formatOrderAmount(null)).toBe('—');
        expect(formatOrderAmount('123.00')).toBe('₹123.00');
    });

    it('preserves large precise amounts instead of rounding them through Number', () => {
        expect(formatOrderAmount('9007199254740993.01')).toBe('₹9,00,71,99,25,47,40,993.01');
    });

    it('formats PO dates as calendar dates without applying browser timezone offsets', () => {
        expect(formatOrderDate('2026-10-09')).toContain('2026');
        expect(formatOrderDate('2026-10-09')).toContain('9');
    });

    it('formats the server acceptance instant as a local date and time', () => {
        const result = formatAcceptedAt('2026-10-09T10:24:00+00:00');
        expect(result.date).toContain('2026');
        expect(result.time).toMatch(/\d/);
    });
});
