import { describe, expect, it } from 'vitest';
import { ApiError, ApiErrorKind } from '@/infra/api/api-error';
import type { ResetResponse } from '@/infra/api/po-automation/contracts/demo';
import { resetResponseSchema } from '@/infra/api/po-automation/contracts/demo';
import { canConfirmDemoReset, demoResetErrorKey, hasDemoResetCleanupWarning } from './demo-reset-presentation';

describe('demo reset presentation', () => {
    it('requires typed RESET for both scopes and blocks pending operations', () => {
        expect(canConfirmDemoReset('gmail', '', false)).toBe(false);
        expect(canConfirmDemoReset('all', 'reset', false)).toBe(false);
        expect(canConfirmDemoReset('gmail', 'RESET', false)).toBe(true);
        expect(canConfirmDemoReset('all', ' RESET ', false)).toBe(true);
        expect(canConfirmDemoReset('all', 'RESET', true)).toBe(false);
    });

    it('maps known backend failures to useful instructions without leaking raw diagnostics', () => {
        function httpError(status: number, code: string) {
            return new ApiError({ kind: ApiErrorKind.Http, service: 'po-automation', status, code });
        }
        expect(demoResetErrorKey(httpError(409, 'demo.busy'))).toBe('demo.reset.errors.busy');
        expect(demoResetErrorKey(httpError(403, 'demo.local_only'))).toBe('demo.reset.errors.localOnly');
        expect(demoResetErrorKey(httpError(503, 'demo.unavailable'))).toBe('demo.reset.errors.unavailable');
        expect(demoResetErrorKey(new Error('secret error'))).toBe('demo.reset.errors.generic');
    });

    it('parses real reset counts and distinguishes file cleanup warnings', () => {
        const response: ResetResponse = {
            scope: 'gmail',
            deleted: {
                purchaseOrders: 2,
                poRequests: 3,
                sourceDocuments: 3,
                gmailMessages: 12,
                gmailSyncRuns: 1,
                processingJobs: 10,
                processingAttempts: 15,
            },
            filesDeleted: 3,
            fileCleanupFailures: 0,
        };
        expect(resetResponseSchema.parse(response)).toEqual(response);
        expect(hasDemoResetCleanupWarning(response)).toBe(false);
        expect(hasDemoResetCleanupWarning({ ...response, fileCleanupFailures: 2 })).toBe(true);
        expect(resetResponseSchema.safeParse({ ...response, deleted: { poRequests: 3 } }).success).toBe(false);
    });
});
