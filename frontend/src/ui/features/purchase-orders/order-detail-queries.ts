import { useQuery } from '@tanstack/react-query';
import { getOrder } from '@/infra/api/po-automation/orders';
import { poQueryKeys } from '@/ui/query/po-query-keys';

/** Accepted PO details are immutable in this POC; the server remains the source of truth. */
export function useOrderDetails(orderId: number, enabled: boolean) {
    return useQuery({ queryKey: poQueryKeys.orders.detail(orderId), queryFn: () => getOrder(orderId), enabled });
}
