import { ApiError, ApiErrorKind } from '@/infra/api/api-error';

/** Returns only safely displayable API details, never internal stack traces. */
export function getSafeErrorMessage(error: unknown): string | null {
    if (!(error instanceof ApiError)) return null;
    if (error.kind === ApiErrorKind.Http && error.status !== undefined && error.status < 500) {
        return error.detail ?? error.title ?? null;
    }
    return null;
}
