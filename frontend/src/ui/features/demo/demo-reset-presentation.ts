import { ApiError } from '@/infra/api/api-error';
import type { ResetResponse, ResetScope } from '@/infra/api/po-automation/contracts/demo';

/** Keep destructive reset errors actionable without echoing unknown server diagnostics. */
export function demoResetErrorKey(error: unknown): string {
    if (error instanceof ApiError) {
        if (error.code === 'demo.busy' || error.status === 409) return 'demo.reset.errors.busy';
        if (error.code === 'demo.local_only' || error.status === 403) return 'demo.reset.errors.localOnly';
        if (error.code === 'demo.unavailable' || error.status === 503) return 'demo.reset.errors.unavailable';
    }
    return 'demo.reset.errors.generic';
}

/** Both scopes are destructive and require an explicit typed confirmation. */
export function canConfirmDemoReset(scope: ResetScope, confirmation: string, pending: boolean): boolean {
    return (scope === 'gmail' || scope === 'all') && confirmation.trim() === 'RESET' && !pending;
}

/** The server may commit deletions before filesystem cleanup fails; never call that a clean success. */
export function hasDemoResetCleanupWarning(result: ResetResponse): boolean {
    return result.fileCleanupFailures > 0;
}
