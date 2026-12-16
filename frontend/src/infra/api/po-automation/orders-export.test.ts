import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRequest = vi.hoisted(() => vi.fn());
vi.mock('@/infra/api/api-client', () => ({ createApiClient: () => ({ request: mockRequest }) }));

import { allOrdersExcelFilename, exportAllOrdersExcel, exportOrderExcel } from './orders';

beforeEach(() => mockRequest.mockReset());

describe('single purchase order Excel API', () => {
    it('downloads the selected order as binary and passes the cancellation signal', async () => {
        const signal = new AbortController().signal;
        const file = new Blob(['xlsx'], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        mockRequest.mockResolvedValue(file);
        await expect(exportOrderExcel(35, signal)).resolves.toBe(file);
        expect(mockRequest).toHaveBeenCalledWith({
            method: 'GET',
            url: '/purchase-orders/35/export/excel',
            responseType: 'blob',
            signal,
        });
    });

    it.each([
        new Blob([], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
        new Blob(['{"error":"failed"}'], { type: 'application/problem+json' }),
    ])('rejects an empty export or JSON masquerading as a file', async (file) => {
        mockRequest.mockResolvedValue(file);
        await expect(exportOrderExcel(35)).rejects.toMatchObject({ kind: 'invalid-response' });
    });
});

describe('all purchase orders Excel API', () => {
    it('uses the bulk endpoint without list filters or pagination and allows a longer generation time', async () => {
        const signal = new AbortController().signal;
        const file = new Blob(['xlsx'], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        mockRequest.mockResolvedValue(file);
        await expect(exportAllOrdersExcel(signal)).resolves.toBe(file);
        expect(mockRequest).toHaveBeenCalledWith({
            method: 'GET',
            url: '/purchase-orders/export/excel',
            responseType: 'blob',
            signal,
            timeout: 120_000,
        });
        expect(allOrdersExcelFilename(new Date('2026-10-12T22:30:00Z'))).toBe('Purchase-Orders-2026-10-12.xlsx');
    });

    it('rejects problem responses rather than downloading JSON as a workbook', async () => {
        mockRequest.mockResolvedValue(new Blob(['{"error":"failed"}'], { type: 'application/problem+json' }));
        await expect(exportAllOrdersExcel()).rejects.toMatchObject({ kind: 'invalid-response' });
    });
});
