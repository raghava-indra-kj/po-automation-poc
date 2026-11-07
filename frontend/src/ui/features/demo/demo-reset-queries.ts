import { useMutation, useQueryClient } from '@tanstack/react-query';
import { resetDemo } from '@/infra/api/po-automation/demo';
import { poQueryKeys } from '@/ui/query/po-query-keys';

/** The backend owns reset transactions. Refresh every affected client cache after confirmation. */
export function useDemoReset() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: resetDemo,
        onSuccess: async () => {
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: poQueryKeys.requests.all }),
                queryClient.invalidateQueries({ queryKey: poQueryKeys.orders.all }),
                queryClient.invalidateQueries({ queryKey: poQueryKeys.processing.all }),
                queryClient.invalidateQueries({ queryKey: poQueryKeys.documents.all }),
                queryClient.invalidateQueries({ queryKey: poQueryKeys.customerMaster.all }),
                queryClient.invalidateQueries({ queryKey: poQueryKeys.customers.all }),
                queryClient.invalidateQueries({ queryKey: poQueryKeys.products.all }),
                queryClient.invalidateQueries({ queryKey: poQueryKeys.gmail.status }),
            ]);
        },
    });
}
