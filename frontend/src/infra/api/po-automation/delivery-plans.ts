import { requestPOApi } from './client';
import {
    deliveryPlanInputSchema,
    deliveryPlanSuggestionSchema,
    deliveryPlanningDetailsSchema,
    type DeliveryPlanInput,
    type ReviewerAnswer,
} from './contracts/delivery-plans';

export function getDeliveryPlanning(orderId: number, signal?: AbortSignal) {
    return requestPOApi(
        { method: 'GET', url: `/purchase-orders/${orderId}/delivery-plan`, signal },
        deliveryPlanningDetailsSchema,
    );
}

export function suggestDeliveryPlan(orderId: number, signal?: AbortSignal, answers: ReviewerAnswer[] = []) {
    return requestPOApi(
        {
            method: 'POST',
            url: `/purchase-orders/${orderId}/delivery-plan/suggestion`,
            data: answers.length > 0 ? { answers } : undefined,
            signal,
        },
        deliveryPlanSuggestionSchema,
    );
}

export function saveDeliveryPlanDraft(orderId: number, body: DeliveryPlanInput) {
    return requestPOApi(
        { method: 'PUT', url: `/purchase-orders/${orderId}/delivery-plan`, data: deliveryPlanInputSchema.parse(body) },
        deliveryPlanningDetailsSchema,
    );
}

export function confirmDeliveryPlan(orderId: number, body: DeliveryPlanInput) {
    return requestPOApi(
        {
            method: 'POST',
            url: `/purchase-orders/${orderId}/delivery-plan/confirm`,
            data: deliveryPlanInputSchema.parse(body),
        },
        deliveryPlanningDetailsSchema,
    );
}
