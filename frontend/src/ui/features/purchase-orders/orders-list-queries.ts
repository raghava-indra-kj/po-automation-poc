import { useQuery } from '@tanstack/react-query';
import { listOrders } from '@/infra/api/po-automation/orders';
import type { OrdersQuery } from '@/infra/api/po-automation/contracts/orders';
import { poQueryKeys } from '@/ui/query/po-query-keys';
import { ORDERS_PAGE_SIZE, type OrderListFilters } from './orders-filters';

/** Server-side search and pagination; no fabricated rows or client-side sorting. */
export function useOrdersList(filters: OrderListFilters, enabled = true) {
    const query: OrdersQuery = {
        page: filters.page,
        pageSize: filters.pageSize ?? ORDERS_PAGE_SIZE,
        ...(filters.search ? { search: filters.search } : {}),
        ...(filters.sortBy ? { sortBy: filters.sortBy, sortDirection: filters.sortDirection } : {}),
    };

    return useQuery({ queryKey: poQueryKeys.orders.list(query), queryFn: () => listOrders(query), enabled });
}
