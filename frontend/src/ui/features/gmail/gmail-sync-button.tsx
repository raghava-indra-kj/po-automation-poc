import { Button } from '@heroui/react';
import { RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { getSafeErrorMessage } from '@/ui/components/get-safe-error-message';
import { useGmailConnectionStatus, useGmailSync } from './gmail-management-queries';
import { gmailConnectionView, gmailSyncOutcome } from './gmail-presentation';

/** Manual discovery action on Requests; background identification/extraction remain asynchronous. */
export function GmailSyncButton() {
    const { t } = useTranslation(commonNamespace);
    const status = useGmailConnectionStatus();
    const sync = useGmailSync();
    const connected = gmailConnectionView(status.data, status.isPending, status.isError) === 'connected';

    return (
        <div className="po-gmail-sync-inline">
            <Button
                variant="secondary"
                size="md"
                isPending={sync.isPending}
                isDisabled={!connected || sync.isPending}
                onPress={() => sync.mutate()}
                aria-label={t(sync.isPending ? 'gmail.sync.syncing' : 'gmail.sync.action')}
            >
                <RefreshCw size={16} aria-hidden="true" />
                <span className="po-gmail-sync-label">
                    {t(sync.isPending ? 'gmail.sync.syncing' : 'gmail.sync.action')}
                </span>
            </Button>
            {sync.data && (
                <span
                    role="status"
                    className={`po-gmail-sync-feedback po-gmail-sync-feedback--${gmailSyncOutcome(sync.data)}`}
                >
                    {t(`gmail.sync.outcomes.${gmailSyncOutcome(sync.data)}`, { count: sync.data.newMessages })}
                </span>
            )}
            {sync.isError && (
                <span role="alert" className="po-gmail-sync-feedback po-gmail-sync-feedback--failed">
                    {getSafeErrorMessage(sync.error) || t('gmail.sync.error')}
                </span>
            )}
        </div>
    );
}
