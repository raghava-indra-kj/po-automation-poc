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

export function getRequest(requestId: string | number) {
    return requestPOApi({ method: 'GET', url: `/requests/${encodeURIComponent(requestId)}` }, requestDetailsSchema);
}

export function saveRequest(requestId: string | number, changes: ReviewPatch) {
    return requestPOApi(
        { method: 'PATCH', url: `/requests/${encodeURIComponent(requestId)}`, data: reviewPatchSchema.parse(changes) },
        requestDetailsSchema,
    );
}

export function acceptRequest(requestId: string | number) {
    return requestPOApi({ method: 'POST', url: `/requests/${encodeURIComponent(requestId)}/accept` }, acceptResponseSchema);
}

export function rejectRequest(requestId: string | number, reason: string) {
    return requestPOApi(
        { method: 'POST', url: `/requests/${encodeURIComponent(requestId)}/reject`, data: { reason } },
        rejectResponseSchema,
    );
}
