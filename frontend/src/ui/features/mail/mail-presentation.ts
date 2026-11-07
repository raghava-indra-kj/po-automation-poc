import type { MailStatus } from '@/infra/api/po-automation/contracts/mail';

/** A missing response or failed request must never be shown as a working mailbox. */
export type MailView = 'loading' | 'unavailable' | 'ready' | 'notConfigured';

export function mailView(status: MailStatus | undefined, pending: boolean, failed: boolean): MailView {
    if (failed) return 'unavailable';
    if (pending || !status) return 'loading';
    return status.configured ? 'ready' : 'notConfigured';
}

/** Server errors carry no detail, so a failed sync is explained by the run the backend recorded. */
export function lastSyncFailure(status: MailStatus | undefined): string | null {
    const last = status?.lastSync;
    return last?.status === 'FAILED' ? last.errorMessage : null;
}
