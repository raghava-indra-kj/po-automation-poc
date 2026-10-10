import type { GmailStatus, GmailSyncResponse } from '@/infra/api/po-automation/contracts/gmail';

/** A missing response or failed HTTP request must never be displayed as "Connected". */
export type GmailConnectionView = 'loading' | 'unavailable' | 'connected' | 'disconnected' | 'reauth';

export function gmailConnectionView(
    status: GmailStatus | undefined,
    pending: boolean,
    failed: boolean,
): GmailConnectionView {
    if (failed) return 'unavailable';
    if (pending || !status) return 'loading';
    if (status.connected && status.connection?.status === 'CONNECTED') return 'connected';
    if (status.connection?.status === 'REAUTH_REQUIRED') return 'reauth';
    return 'disconnected';
}

/** Status labels never infer that the background worker has completed extraction. */
export function gmailSyncOutcome(result: GmailSyncResponse): 'success' | 'partial' | 'failed' | 'running' {
    if (result.status === 'SUCCEEDED') return 'success';
    if (result.status === 'PARTIAL') return 'partial';
    if (result.status === 'FAILED') return 'failed';
    return 'running';
}
