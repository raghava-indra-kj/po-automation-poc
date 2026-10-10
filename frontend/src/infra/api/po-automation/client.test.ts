import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, ApiErrorKind } from '@/infra/api/api-error';

const mockRequest = vi.hoisted(() => vi.fn());
vi.mock('@/infra/api/api-client', () => ({ createApiClient: () => ({ request: mockRequest }) }));

import { requestPOApi, poApiUrl } from './client';
import { listRequests } from './requests';
import { requestListSchema } from './contracts/requests';

beforeEach(() => mockRequest.mockReset());

describe('typed API request boundary', () => {
    it('keeps routes under /api/v1 and does not send a competing success envelope', async () => {
        mockRequest.mockResolvedValue({ items: [], page: 1, pageSize: 20, total: 0, totalPages: 0 });
        const result = await listRequests({ page: 1, status: 'PENDING_REVIEW' });
        expect(result.total).toBe(0);
        expect(mockRequest).toHaveBeenCalledWith(
            expect.objectContaining({ method: 'GET', url: '/requests', params: { page: 1, status: 'PENDING_REVIEW' } }),
        );
        expect(poApiUrl('/requests')).toMatch(/\/api\/v1\/requests$/);
    });

    it('fails loudly on a malformed backend response', async () => {
        mockRequest.mockResolvedValue({ data: { items: [] } });
        await expect(requestPOApi({ method: 'GET', url: '/requests' }, requestListSchema)).rejects.toMatchObject({
            kind: ApiErrorKind.InvalidResponse,
        });
    });
});
