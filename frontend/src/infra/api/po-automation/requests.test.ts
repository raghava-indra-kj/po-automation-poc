import { AxiosError, AxiosHeaders } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, ApiErrorKind } from '@/infra/api/api-error';
import { DuplicatePurchaseOrderError } from './duplicate-purchase-order';

const request = vi.hoisted(() => vi.fn());
vi.mock('@/infra/api/api-client', () => ({ createApiClient: () => ({ request }) }));
import { acceptRequest, checkRequestDuplicate, suggestLineProducts } from './requests';

const accepted = { requestId: 11, purchaseOrderId: 42, status: 'ACCEPTED', acceptedAt: '2026-10-09T12:00:00Z' };
const existing = { id: 9, poNumber: 'PO-123', customerName: 'Demo Customer', acceptedAt: '2026-10-08T12:00:00Z' };

function conflict(data: unknown, code = 'orders.duplicate_po', status = 409) {
    return new ApiError({
        service: 'po-automation',
        kind: ApiErrorKind.Http,
        status,
        code,
        cause: new AxiosError('Conflict', undefined, undefined, undefined, {
            status,
            statusText: 'Conflict',
            data,
            headers: { 'content-type': 'application/problem+json' },
            config: { headers: new AxiosHeaders() },
        }),
    });
}

beforeEach(() => {
    request.mockReset();
    request.mockResolvedValue(accepted);
});

it('requests product suggestions without a mapping payload and validates the response', async () => {
    const result = {
        suggestions: [
            {
                id: 12,
                sku: 'YRI32ADV-224*B',
                name: 'Relay module',
                imageUrl: null,
                reason: 'The model number matches the description.',
            },
        ],
    };
    request.mockResolvedValue(result);
    const signal = new AbortController().signal;
    await expect(suggestLineProducts('REQ-7K9M2X8P4Q6D', 2, signal)).resolves.toEqual(result);
    expect(request).toHaveBeenLastCalledWith({
        method: 'POST',
        url: '/requests/REQ-7K9M2X8P4Q6D/lines/2/product-suggestions',
        signal,
        timeout: 210_000,
    });
    request.mockResolvedValue({ suggestions: [{ ...result.suggestions[0], id: -1 }] });
    await expect(suggestLineProducts(11, 2)).rejects.toBeInstanceOf(ApiError);
});

describe('purchase order acceptance API', () => {
    it('keeps existing acceptance calls compatible and only opts in when explicitly requested', async () => {
        await expect(acceptRequest('REQ-7K9M2X8P4Q6D')).resolves.toEqual(accepted);
        expect(request).toHaveBeenLastCalledWith({ method: 'POST', url: '/requests/REQ-7K9M2X8P4Q6D/accept' });
        await expect(acceptRequest(11, { allowDuplicate: true })).resolves.toEqual(accepted);
        expect(request).toHaveBeenLastCalledWith({
            method: 'POST',
            url: '/requests/11/accept',
            data: { allowDuplicate: true },
        });
    });

    it('turns a validated duplicate response into a typed confirmation with a safe order identity', async () => {
        const error = conflict({ status: 409, code: 'orders.duplicate_po', data: existing });
        request.mockRejectedValue(error);
        await expect(acceptRequest(11)).rejects.toBeInstanceOf(DuplicatePurchaseOrderError);
        await expect(acceptRequest(11)).rejects.toMatchObject({ order: existing, cause: error });
    });

    it.each([
        undefined,
        { ...existing, id: -1 },
        { ...existing, id: 'https://evil.test' },
        { ...existing, acceptedAt: 'invalid' },
    ])('does not offer an override from malformed duplicate data', async (data) => {
        const error = conflict({ status: 409, code: 'orders.duplicate_po', data });
        request.mockRejectedValue(error);
        await expect(acceptRequest(11)).rejects.toBe(error);
    });

    it('preserves unrelated conflicts and network errors', async () => {
        const error = conflict({ status: 409, code: 'requests.not_editable', data: existing }, 'requests.not_editable');
        request.mockRejectedValueOnce(error);
        await expect(acceptRequest(11)).rejects.toBe(error);
        const offline = new Error('offline');
        request.mockRejectedValueOnce(offline);
        await expect(acceptRequest(11)).rejects.toBe(offline);
    });
});

describe('read-only duplicate lookup API', () => {
    it('checks draft values without saving and forwards the abort signal', async () => {
        const signal = new AbortController().signal;
        request.mockResolvedValue({ existingOrder: existing });
        await expect(
            checkRequestDuplicate(11, { customerName: ' Demo Customer ', poNumber: ' PO-123 ' }, signal),
        ).resolves.toEqual({ existingOrder: existing });
        expect(request).toHaveBeenCalledExactlyOnceWith({
            method: 'POST',
            url: '/requests/11/duplicate-check',
            data: { customerName: 'Demo Customer', poNumber: 'PO-123' },
            signal,
        });
    });

    it('accepts no match but rejects malformed order links', async () => {
        request.mockResolvedValueOnce({ existingOrder: null });
        await expect(checkRequestDuplicate(11, { customerName: 'Customer', poNumber: 'PO-1' })).resolves.toEqual({
            existingOrder: null,
        });
        request.mockResolvedValueOnce({ existingOrder: { ...existing, id: 'evil' } });
        await expect(checkRequestDuplicate(11, { customerName: 'Customer', poNumber: 'PO-1' })).rejects.toThrow();
    });
});
