import { requestPOApi } from './client';
import { duplicatePurchaseOrderError } from './duplicate-purchase-order';
import {
    customerResolutionBodySchema,
    resolutionBodySchema,
    productSuggestionsSchema,
    batchProductSuggestionsSchema,
    productMatchApplySchema,
    type ProductMatchApply,
    type CustomerResolutionBody,
    type ResolutionBody,
} from './contracts/resolutions';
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

/** Read-only AI suggestions. Choosing and mapping a product remain separate reviewer actions. */
export function suggestLineProducts(requestId: string | number, lineNumber: number, signal?: AbortSignal) {
    return requestPOApi(
        {
            method: 'POST',
            url: `/requests/${encodeURIComponent(requestId)}/lines/${lineNumber}/product-suggestions`,
            signal,
            timeout: 210_000,
        },
        productSuggestionsSchema,
    );
}

export function suggestRequestProducts(requestId: string | number) {
    return requestPOApi(
        { method: 'POST', url: `/requests/${encodeURIComponent(requestId)}/product-suggestions`, timeout: 210_000 },
        batchProductSuggestionsSchema,
    );
}

export function applyProductMatches(requestId: string | number, body: ProductMatchApply) {
    return requestPOApi(
        {
            method: 'POST',
            url: `/requests/${encodeURIComponent(requestId)}/product-matches`,
            data: productMatchApplySchema.parse(body),
        },
        requestDetailsSchema,
    );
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

/** Applies one recorded action to a flagged line and returns the re-checked request. */
export function resolveLine(requestId: string | number, lineNumber: number, body: ResolutionBody) {
    return requestPOApi(
        {
            method: 'POST',
            url: `/requests/${encodeURIComponent(requestId)}/lines/${lineNumber}/resolutions`,
            data: resolutionBodySchema.parse(body),
        },
        requestDetailsSchema,
    );
}

export function createLineProduct(
    requestId: string | number,
    lineNumber: number,
    body: {
        issue: 'MISSING_CODE' | 'NOT_SUPPLIED';
        expectedProductCode: string | null;
        expectedDescription: string | null;
        product: import('./contracts/products').ProductInput;
    },
) {
    return requestPOApi(
        { method: 'POST', url: `/requests/${encodeURIComponent(requestId)}/lines/${lineNumber}/product`, data: body },
        requestDetailsSchema,
    );
}

/** Links or creates the request's customer or delivery address and returns the updated request. */
export function resolveCustomer(requestId: string | number, body: CustomerResolutionBody) {
    return requestPOApi(
        {
            method: 'POST',
            url: `/requests/${encodeURIComponent(requestId)}/customer-resolutions`,
            data: customerResolutionBodySchema.parse(body),
        },
        requestDetailsSchema,
    );
}

export function rejectRequest(requestId: string | number, reason: string) {
    return requestPOApi(
        { method: 'POST', url: `/requests/${encodeURIComponent(requestId)}/reject`, data: { reason } },
        rejectResponseSchema,
    );
}
