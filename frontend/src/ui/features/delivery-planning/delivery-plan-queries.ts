import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DeliveryPlanInput } from '@/infra/api/po-automation/contracts/delivery-plans';
import type { OrderDetails } from '@/infra/api/po-automation/contracts/orders';
import {
    confirmDeliveryPlan,
    getDeliveryPlanning,
    saveDeliveryPlanDraft,
} from '@/infra/api/po-automation/delivery-plans';
import { poQueryKeys } from '@/ui/query/po-query-keys';

export function useDeliveryPlanning(orderId: number, enabled = true) {
    return useQuery({
        queryKey: poQueryKeys.orders.deliveryPlan(orderId),
        queryFn: ({ signal }) => getDeliveryPlanning(orderId, signal),
        enabled,
        refetchOnWindowFocus: false,
    });
}

export function useDeliveryPlanSave(orderId: number) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ body, confirm }: { body: DeliveryPlanInput; confirm: boolean }) =>
            confirm ? confirmDeliveryPlan(orderId, body) : saveDeliveryPlanDraft(orderId, body),
        onSuccess: async (result) => {
            const queryKey = poQueryKeys.orders.deliveryPlan(orderId);
            const detailKey = poQueryKeys.orders.detail(orderId);
            // A read started before the write must not replace the saved revision in the cache.
            await queryClient.cancelQueries({ queryKey, exact: true });
            queryClient.setQueryData(queryKey, result);
            const plan = result.plan;
            queryClient.setQueryData<OrderDetails>(detailKey, (order) =>
                order
                    ? {
                          ...order,
                          deliveryPlan: plan ? { status: plan.status, deliveryCount: plan.deliveries.length } : null,
                      }
                    : undefined,
            );
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: poQueryKeys.orders.lists }),
                queryClient.invalidateQueries({ queryKey: detailKey, exact: true }),
            ]);
        },
    });
}
