import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRequest = vi.hoisted(() => vi.fn());
vi.mock('@/infra/api/api-client', () => ({ createApiClient: () => ({ request: mockRequest }) }));

import { resetDemo } from './demo';

const response = {
    scope: 'all',
    deleted: {
        purchaseOrders: 2,
        poRequests: 2,
        sourceDocuments: 2,
        gmailMessages: 5,
        gmailSyncRuns: 1,
        processingJobs: 8,
        processingAttempts: 11,
    },
    filesDeleted: 2,
    fileCleanupFailures: 0,
};

beforeEach(() => mockRequest.mockReset());

describe('demo reset API contract', () => {
    it('always requests a full reset with the backend-required confirmation', async () => {
        mockRequest.mockResolvedValue(response);
        await expect(resetDemo()).resolves.toEqual(response);
        expect(mockRequest).toHaveBeenCalledWith({
            method: 'POST',
            url: '/demo/reset',
            data: { scope: 'all', confirmation: 'RESET' },
        });
    });

    it('rejects an incomplete or fabricated successful reset response', async () => {
        mockRequest.mockResolvedValue({ scope: 'all', deleted: { poRequests: 1 } });
        await expect(resetDemo()).rejects.toThrow();
    });
});
