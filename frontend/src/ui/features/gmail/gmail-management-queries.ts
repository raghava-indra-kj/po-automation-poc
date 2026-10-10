import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { disconnectGmail, getGmailStatus, syncGmail } from '@/infra/api/po-automation/gmail';
import { poQueryKeys } from '@/ui/query/po-query-keys';

const GMAIL_REFRESH_MS = 30_000;
const OAUTH_REFRESH_MS = 3_000;

/** Refresh on focus and periodically; OAuth is completed in another browser tab. */
export function useGmailConnectionStatus(checkingAuthorization = false) {
    return useQuery({
        queryKey: poQueryKeys.gmail.status,
        queryFn: getGmailStatus,
        refetchInterval: checkingAuthorization ? OAUTH_REFRESH_MS : GMAIL_REFRESH_MS,
        refetchOnWindowFocus: true,
    });
}

/** Discovery schedules downstream worker jobs; it does not mean all POs have been extracted. */
export function useGmailSync() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: syncGmail,
        onError: async () => {
            // A revoked Google grant may change the connection to REAUTH_REQUIRED.
            await queryClient.invalidateQueries({ queryKey: poQueryKeys.gmail.status });
        },
        onSuccess: async () => {
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: poQueryKeys.gmail.status }),
                queryClient.invalidateQueries({ queryKey: poQueryKeys.requests.all }),
                queryClient.invalidateQueries({ queryKey: poQueryKeys.processing.all }),
                queryClient.invalidateQueries({ queryKey: poQueryKeys.documents.all }),
            ]);
        },
    });
}

/** Disconnect affects stored OAuth credentials, not the previously imported PO records. */
export function useGmailDisconnect() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: disconnectGmail,
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: poQueryKeys.gmail.status });
        },
    });
}
