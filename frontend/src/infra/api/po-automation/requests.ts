import { requestPOApi } from './client';
import { duplicatePurchaseOrderError } from './duplicate-purchase-order';
import {
    acceptBodySchema,
    acceptResponseSchema,
    duplicateCheckBodySchema,
    duplicateCheckResultSchema,
    rejectResponseSchema,
    requestDetailsSchema,
    requestListSchema,
    requestsQuerySchema,
    reviewPatchSchema,
    type RequestsQuery,
    type ReviewPatch,
    type AcceptBody,
    type DuplicateCheckBody,
} from './contracts/requests';

export function listRequests(query: RequestsQuery = {}) {
    return requestPOApi(
        { method: 'GET', url: '/requests', params: requestsQuerySchema.parse(query) },
        requestListSchema,
    );
}

export function getRequest(requestId: string | number) {
    return requestPOApi({ method: 'GET', url: `/requests/${encodeURIComponent(requestId)}` }, requestDetailsSchema);
}

export function checkRequestDuplicate(requestId: string | number, identity: DuplicateCheckBody, signal?: AbortSignal) {
    return requestPOApi(
        {
            method: 'POST',
            url: `/requests/${encodeURIComponent(requestId)}/duplicate-check`,
            data: duplicateCheckBodySchema.parse(identity),
            signal,
        },
        duplicateCheckResultSchema,
    );
}

export function saveRequest(requestId: string | number, changes: ReviewPatch) {
    return requestPOApi(
        { method: 'PATCH', url: `/requests/${encodeURIComponent(requestId)}`, data: reviewPatchSchema.parse(changes) },
        requestDetailsSchema,
    );
}

export async function acceptRequest(requestId: string | number, options?: AcceptBody) {
    try {
        return await requestPOApi(
            {
                method: 'POST',
                url: `/requests/${encodeURIComponent(requestId)}/accept`,
                ...(options ? { data: acceptBodySchema.parse(options) } : {}),
            },
            acceptResponseSchema,
        );
    } catch (error) {
        throw duplicatePurchaseOrderError(error) ?? error;
    }
}

export function rejectRequest(requestId: string | number, reason: string) {
    return requestPOApi(
        { method: 'POST', url: `/requests/${encodeURIComponent(requestId)}/reject`, data: { reason } },
        rejectResponseSchema,
    );
}
