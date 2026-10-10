import { describe, expect, it } from 'vitest';
import { ApiError } from './api-error';
import { mapApiError } from './api-error-mapper';

describe('backend problem details', () => {
    it('preserves namespaced FastAPI problem codes and the request identifier', () => {
        const result = mapApiError(
            {
                isAxiosError: true,
                response: {
                    status: 409,
                    data: {
                        type: 'about:blank',
                        title: 'Request not editable',
                        status: 409,
                        detail: 'Only Requests pending review can be changed.',
                        code: 'requests.not_editable',
                        requestId: 'abc-123',
                    },
                    headers: { 'content-type': 'application/problem+json' },
                },
            },
            { service: 'po-automation' },
        );
        expect(result).toBeInstanceOf(ApiError);
        expect((result as ApiError).code).toBe('requests.not_editable');
        expect((result as ApiError).requestId).toBe('abc-123');
    });
});
