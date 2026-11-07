import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getMailStatus, syncMail } from '@/infra/api/po-automation/mail';
import { poQueryKeys } from '@/ui/query/po-query-keys';

const MAIL_REFRESH_MS = 30_000;

export function useMailStatus() {
    return useQuery({
        queryKey: poQueryKeys.mail.status,
        queryFn: getMailStatus,
        refetchInterval: MAIL_REFRESH_MS,
        refetchOnWindowFocus: true,
    });
}

/** A sync queues new emails for the worker; it does not mean their orders are already extracted. */
export function useMailSync() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: syncMail,
        // A failed sync is recorded too, and the status explains why it failed.
        onError: async () => {
            await queryClient.invalidateQueries({ queryKey: poQueryKeys.mail.status });
        },
        onSuccess: async () => {
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: poQueryKeys.mail.status }),
                queryClient.invalidateQueries({ queryKey: poQueryKeys.requests.all }),
                queryClient.invalidateQueries({ queryKey: poQueryKeys.processing.all }),
                queryClient.invalidateQueries({ queryKey: poQueryKeys.documents.all }),
            ]);
        },
    });
}
