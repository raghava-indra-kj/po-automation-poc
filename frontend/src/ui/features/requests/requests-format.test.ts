import { describe, expect, it } from 'vitest';
import type { RequestSummary } from '@/infra/api/po-automation/contracts/requests';
import { formatRequestAmount, formatRequestReceivedAt, getRequestIdentity } from './requests-format';

const request: RequestSummary = {
    id: 12,
    poNumber: null,
    poDate: null,
    buyerName: null,
    supplierName: null,
    grandTotal: null,
    currency: null,
    status: 'PROCESSING',
    source: 'UPLOAD',
    documentId: 9,
    originalFilename: 'Incoming_PO.docx',
    receivedAt: '2026-10-09T10:24:00+00:00',
    createdAt: '2026-10-09T10:24:00+00:00',
    itemCount: 0,
};

describe('Requests field formatting', () => {
    it('shows the actual buyer and PO reference when available', () => {
        expect(getRequestIdentity({ ...request, buyerName: ' Velvet Roots Beauty ', poNumber: 'PO-2026-10' })).toEqual({
            title: 'Velvet Roots Beauty',
            subtitle: 'PO-2026-10',
        });
    });

    it('falls back to original filename without fabricating an unidentified buyer', () => {
        expect(getRequestIdentity(request)).toEqual({ title: 'Incoming_PO.docx', subtitle: 'Request #12' });
        expect(getRequestIdentity({ ...request, originalFilename: null })).toEqual({
            title: 'Request #12',
            subtitle: 'Request #12',
        });
    });

    it('does not invent an amount or currency', () => {
        expect(formatRequestAmount(null, 'INR')).toBe('—');
        expect(formatRequestAmount('1250.50', null)).toContain('1,250.50');
        expect(formatRequestAmount('85384.80', 'INR')).toMatch(/85,384\.80/);
        expect(formatRequestAmount('9000.00', 'USD')).toContain('9,000.00');
        expect(formatRequestAmount('9000.00', 'INVALID-CURRENCY')).toBe('9000.00 INVALID-CURRENCY');
    });

    it('formats a genuine ISO timestamp into nonempty date/time components', () => {
        const received = formatRequestReceivedAt(request.receivedAt);
        expect(received.date.length).toBeGreaterThan(3);
        expect(received.time.length).toBeGreaterThan(2);
    });
});
