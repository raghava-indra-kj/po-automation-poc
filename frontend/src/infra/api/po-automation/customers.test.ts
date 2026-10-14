import { beforeEach, describe, expect, it, vi } from 'vitest';
const request = vi.hoisted(() => vi.fn());
vi.mock('@/infra/api/api-client', () => ({ createApiClient: () => ({ request }) }));
import { lookupCustomers } from './customers';
beforeEach(() => request.mockReset());
describe('customer lookup API contract', () => {
    it('passes scope, pagination, search and cancellation, and validates the response', async () => {
        const data = { items: [{ name: 'Alpha Ltd' }], page: 1, pageSize: 20, total: 1, totalPages: 1 };
        request.mockResolvedValue(data);
        const signal = new AbortController().signal;
        await expect(
            lookupCustomers({ scope: 'requests', search: 'Alpha', page: 1, pageSize: 20 }, signal),
        ).resolves.toEqual(data);
        expect(request).toHaveBeenCalledWith({
            method: 'GET',
            url: '/customers',
            params: { scope: 'requests', search: 'Alpha', page: 1, pageSize: 20 },
            signal,
        });
    });
    it('rejects malformed lookup results', async () => {
        request.mockResolvedValue({ items: [{ name: null }], page: 1, pageSize: 20, total: 1, totalPages: 1 });
        await expect(lookupCustomers({ scope: 'purchase-orders' })).rejects.toMatchObject({ kind: 'invalid-response' });
    });
});
