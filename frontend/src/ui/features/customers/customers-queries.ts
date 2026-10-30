import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CustomerInput } from '@/infra/api/po-automation/contracts/customers';
import {
    createCustomer,
    deleteCustomer,
    getCustomer,
    listCustomerMaster,
    updateCustomer,
} from '@/infra/api/po-automation/customer-master';
import { poQueryKeys } from '@/ui/query/po-query-keys';
import { CUSTOMERS_PAGE_SIZE, type CustomerListFilters } from './customers-filters';

/** Server-side search and pagination over the customer master. */
export function useCustomerMasterList(filters: CustomerListFilters) {
    const query = {
        page: filters.page,
        pageSize: CUSTOMERS_PAGE_SIZE,
        ...(filters.search ? { search: filters.search } : {}),
    };
    return useQuery({ queryKey: poQueryKeys.customerMaster.list(query), queryFn: () => listCustomerMaster(query) });
}

/** Loads a customer with its addresses only while it is needed. */
export function useCustomer(customerId: number | null) {
    return useQuery({
        queryKey: poQueryKeys.customerMaster.detail(customerId ?? 0),
        queryFn: () => getCustomer(customerId!),
        enabled: customerId !== null,
    });
}

/** Saving a customer can link requests waiting for review, so request queries are refreshed too. */
export function useSaveCustomer() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, customer }: { id: number | null; customer: CustomerInput }) =>
            id === null ? createCustomer(customer) : updateCustomer(id, customer),
        onSuccess: async (saved) => {
            queryClient.setQueryData(poQueryKeys.customerMaster.detail(saved.id), saved);
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: poQueryKeys.customerMaster.all }),
                queryClient.invalidateQueries({ queryKey: poQueryKeys.requests.all }),
            ]);
        },
    });
}

export function useDeleteCustomer() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: deleteCustomer,
        onSuccess: async (_result, customerId) => {
            queryClient.removeQueries({ queryKey: poQueryKeys.customerMaster.detail(customerId) });
            await queryClient.invalidateQueries({ queryKey: poQueryKeys.customerMaster.all });
        },
    });
}
