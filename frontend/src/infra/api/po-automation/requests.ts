import { requestPOApi } from './client';
import {
    acceptResponseSchema,
    rejectResponseSchema,
    requestDetailsSchema,
    requestListSchema,
    requestsQuerySchema,
    reviewPatchSchema,
    type RequestsQuery,
    type ReviewPatch,
} from './contracts/requests';

export function listRequests(query: RequestsQuery = {}) {
    return requestPOApi(
        { method: 'GET', url: '/requests', params: requestsQuerySchema.parse(query) },
        requestListSchema,
    );
}

export function getRequest(requestId: number) {
    return requestPOApi({ method: 'GET', url: `/requests/${requestId}` }, requestDetailsSchema);
}

export function saveRequest(requestId: number, changes: ReviewPatch) {
    return requestPOApi(
        { method: 'PATCH', url: `/requests/${requestId}`, data: reviewPatchSchema.parse(changes) },
        requestDetailsSchema,
    );
}

export function acceptRequest(requestId: number) {
    return requestPOApi({ method: 'POST', url: `/requests/${requestId}/accept` }, acceptResponseSchema);
}

export function rejectRequest(requestId: number, reason: string) {
    return requestPOApi(
        { method: 'POST', url: `/requests/${requestId}/reject`, data: { reason } },
        rejectResponseSchema,
    );
}
