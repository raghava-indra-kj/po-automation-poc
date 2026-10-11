import { describe, expect, it } from 'vitest';
import type { RequestSummary } from '@/infra/api/po-automation/contracts/requests';
import {
    formatRequestAmount,
    formatRequestQuantity,
    formatRequestReceivedAt,
    getRequestIdentity,
} from './requests-format';

const request: RequestSummary = {
    id: 12,
    reference: 'REQ-8M3P6K9X2D7Q',
    poNumber: null,
    poDate: null,
    buyerName: null,
    supplierName: null,
    grandTotal: null,
    currency: 'INR',
    status: 'PROCESSING',
    source: 'UPLOAD',
    documentId: 9,
    originalFilename: 'Incoming_PO.docx',
    receivedAt: '2026-10-09T10:24:00+00:00',
    createdAt: '2026-10-09T10:24:00+00:00',
    itemCount: 0,
};

describe('Requests field formatting', () => {
    it('groups quantities, removes trailing zeros and combines the actual unit', () => {
        expect(formatRequestQuantity('5000.000', 'Kg')).toBe('5,000 Kg');
        expect(formatRequestQuantity('1250.250', ' Liter ')).toBe('1,250.25 Liter');
        expect(formatRequestQuantity('5.000', null)).toBe('5');
        expect(formatRequestQuantity('9007199254740991.123', 'Kg')).toBe('9,007,199,254,740,991.123 Kg');
    });

    it('preserves zero and explicitly shows missing quantities without inventing units', () => {
        expect(formatRequestQuantity('0.000', 'L')).toBe('0 L');
        expect(formatRequestQuantity(null, 'Kg')).toBe('— Kg');
        expect(formatRequestQuantity(null, null)).toBe('—');
        expect(formatRequestQuantity('5.000', ' ')).toBe('5');
    });

    it('shows the actual buyer and PO reference when available', () => {
        expect(getRequestIdentity({ ...request, buyerName: ' Velvet Roots Beauty ', poNumber: 'PO-2026-10' })).toEqual({
            title: 'Velvet Roots Beauty',
            subtitle: 'PO-2026-10',
        });
    });

    it('falls back to original filename without fabricating an unidentified buyer', () => {
        expect(getRequestIdentity(request)).toEqual({ title: 'Incoming_PO.docx', subtitle: request.reference });
        expect(getRequestIdentity({ ...request, originalFilename: null })).toEqual({
            title: request.reference,
            subtitle: request.reference,
        });
    });

    it('uses INR without inventing missing amounts', () => {
        expect(formatRequestAmount(null)).toBe('—');
        expect(formatRequestAmount('1250.50')).toContain('1,250.50');
        expect(formatRequestAmount('85384.80')).toMatch(/85,384\.80/);
        expect(formatRequestAmount('9000.00')).toContain('9,000.00');
        expect(formatRequestAmount('9000.00')).toBe('₹9,000.00');
    });

    it('formats a genuine ISO timestamp into nonempty date/time components', () => {
        const received = formatRequestReceivedAt(request.receivedAt);
        expect(received.date.length).toBeGreaterThan(3);
        expect(received.time.length).toBeGreaterThan(2);
    });
});
