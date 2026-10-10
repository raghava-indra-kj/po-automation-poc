import { describe, expect, it } from 'vitest';
import { formatAcceptedAt, formatOrderAmount, formatOrderDate } from './orders-format';

describe('Purchase Orders display formatting', () => {
    it('uses actual currency, without inventing INR when currency is missing', () => {
        expect(formatOrderAmount('85384.80', 'INR')).toContain('85,384.80');
        expect(formatOrderAmount('85384.80', 'INR')).toContain('₹');
        expect(formatOrderAmount('85384.80', 'USD')).toContain('$');
        expect(formatOrderAmount(null, 'INR')).toBe('—');
        expect(formatOrderAmount('123.00', null)).not.toContain('₹');
    });

    it('preserves large precise amounts instead of rounding them through Number', () => {
        expect(formatOrderAmount('9007199254740993.01', 'INR')).toBe('9007199254740993.01 INR');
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
