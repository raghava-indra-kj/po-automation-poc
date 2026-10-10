import { useEffect, useState } from 'react';
import { Button, Modal } from '@heroui/react';
import { AlertTriangle, ExternalLink, MailCheck, RefreshCw, Unplug } from 'lucide-react';
import { SiGmail } from 'react-icons/si';
import { useTranslation } from 'react-i18next';
import type { GmailStatus } from '@/infra/api/po-automation/contracts/gmail';
import { gmailConnectUrl } from '@/infra/api/po-automation/gmail';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { getSafeErrorMessage } from '@/ui/components/get-safe-error-message';
import { StatusChip } from '@/ui/components/status-chip';
import { gmailConnectionView, gmailSyncOutcome } from './gmail-presentation';
import { useGmailDisconnect, useGmailSync } from './gmail-management-queries';
import './gmail.css';

type GmailManagementDialogProps = {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    status: GmailStatus | undefined;
    isLoading: boolean;
    isError: boolean;
    error: unknown;
    isCheckingAuthorization: boolean;
    onBeginAuthorization: () => void;
    onStopAuthorizationCheck: () => void;
    onRefreshStatus: () => void;
};

/** One modal contains connection, sync, and inline disconnect confirmation—no nested dialogs. */
export function GmailManagementDialog({
    isOpen,
    onOpenChange,
    status,
    isLoading,
    isError,
    error,
    isCheckingAuthorization,
    onBeginAuthorization,
    onStopAuthorizationCheck,
    onRefreshStatus,
}: GmailManagementDialogProps) {
    const { t } = useTranslation(commonNamespace);
    const [confirmDisconnect, setConfirmDisconnect] = useState(false);
    const disconnect = useGmailDisconnect();
    const sync = useGmailSync();
    const current = gmailConnectionView(status, isLoading, isError);
    const busy = sync.isPending || disconnect.isPending;
    const connected = current === 'connected';

    useEffect(() => {
        if (connected) onStopAuthorizationCheck();
    }, [connected, onStopAuthorizationCheck]);

    function close() {
        if (busy) return;
        setConfirmDisconnect(false);
        disconnect.reset();
        sync.reset();
        onOpenChange(false);
    }

    function changeOpen(open: boolean) {
        if (!open) close();
        else onOpenChange(true);
    }

    async function confirmDisconnection() {
        if (disconnect.isPending) return;
        try {
            await disconnect.mutateAsync();
            setConfirmDisconnect(false);
            onStopAuthorizationCheck();
            sync.reset();
        } catch {
            // Keep confirmation and show the actionable error below.
        }
    }

    return (
        <Modal>
            <Modal.Backdrop
                isOpen={isOpen}
                onOpenChange={changeOpen}
                isDismissable={!busy}
                isKeyboardDismissDisabled={busy}
            >
                <Modal.Container size="md" placement="center" scroll="inside" className="po-gmail-modal-container">
                    <Modal.Dialog aria-label={t('gmail.manage.title')} className="po-gmail-modal-dialog">
                        <Modal.Header className="po-gmail-modal-header">
                            <div className="po-gmail-heading">
                                <span className="po-gmail-header-icon" aria-hidden="true">
                                    <SiGmail />
                                </span>
                                <div>
                                    <Modal.Heading>{t('gmail.manage.title')}</Modal.Heading>
                                    <p>{t('gmail.manage.description')}</p>
                                </div>
                            </div>
                            {!busy && <Modal.CloseTrigger />}
                        </Modal.Header>
                        <Modal.Body className="po-gmail-modal-body">
                            <section className="po-gmail-connection-summary" aria-label={t('gmail.manage.connection')}>
                                <div className="po-gmail-summary-title">
                                    <strong>{t('gmail.manage.connection')}</strong>
                                    {connected && <StatusChip status="CONNECTED" />}
                                    {current === 'reauth' && <StatusChip status="REAUTH_REQUIRED" />}
                                    {current === 'disconnected' && <StatusChip status="DISCONNECTED" />}
                                </div>
                                {isLoading ? (
                                    <p role="status">{t('gmail.manage.loading')}</p>
                                ) : isError ? (
                                    <div role="alert" className="po-gmail-message po-gmail-message--error">
                                        <p>{getSafeErrorMessage(error) || t('gmail.manage.unavailable')}</p>
                                        <Button variant="secondary" size="sm" onPress={onRefreshStatus}>
                                            {t('feedback.retry')}
                                        </Button>
                                    </div>
                                ) : (
                                    <>
                                        <p className="po-gmail-account-email">
                                            {status?.connection?.email || t('gmail.manage.noAccount')}
                                        </p>
                                        {connected && (
                                            <p className="po-gmail-help-text">{t('gmail.manage.connectedHint')}</p>
                                        )}
                                        {disconnect.isSuccess && current === 'disconnected' && (
                                            <p role="status" className="po-gmail-message po-gmail-message--success">
                                                <MailCheck size={16} aria-hidden="true" />
                                                {t('gmail.manage.disconnectedSuccess')}
                                            </p>
                                        )}
                                        {current === 'reauth' && (
                                            <p className="po-gmail-help-text">{t('gmail.manage.reauthHint')}</p>
                                        )}
                                        {current === 'disconnected' && (
                                            <p className="po-gmail-help-text">{t('gmail.manage.disconnectedHint')}</p>
                                        )}
                                    </>
                                )}
                            </section>
                            {!isError && !isLoading && !connected && (
                                <section className="po-gmail-authorization">
                                    <a
                                        className="po-gmail-connect-link"
                                        href={gmailConnectUrl()}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={onBeginAuthorization}
                                    >
                                        <ExternalLink size={16} aria-hidden="true" />
                                        {t(current === 'reauth' ? 'gmail.manage.reconnect' : 'gmail.manage.connect')}
                                    </a>
                                    <p>{t('gmail.manage.oauthNote')}</p>
                                    {isCheckingAuthorization && (
                                        <div className="po-gmail-authorization-check" role="status">
                                            <span>{t('gmail.manage.checking')}</span>
                                            <Button variant="secondary" size="sm" onPress={onRefreshStatus}>
                                                {t('gmail.manage.refresh')}
                                            </Button>
                                        </div>
                                    )}
                                </section>
                            )}
                            {connected && (
                                <section className="po-gmail-sync-section" aria-label={t('gmail.sync.section')}>
                                    <div className="po-gmail-section-heading">
                                        <strong>{t('gmail.sync.section')}</strong>
                                        <Button
                                            size="sm"
                                            variant="secondary"
                                            isPending={sync.isPending}
                                            isDisabled={sync.isPending || confirmDisconnect}
                                            onPress={() => sync.mutate()}
                                        >
                                            <RefreshCw size={15} aria-hidden="true" />
                                            {t(sync.isPending ? 'gmail.sync.syncing' : 'gmail.sync.action')}
                                        </Button>
                                    </div>
                                    <p className="po-gmail-help-text">{t('gmail.sync.description')}</p>
                                    {sync.data && (
                                        <div
                                            role="status"
                                            className={`po-gmail-message po-gmail-message--${gmailSyncOutcome(sync.data)}`}
                                        >
                                            <strong>
                                                {t(`gmail.sync.outcomes.${gmailSyncOutcome(sync.data)}`, {
                                                    count: sync.data.newMessages,
                                                })}
                                            </strong>
                                            {sync.data.errorMessage && <p>{sync.data.errorMessage}</p>}
                                        </div>
                                    )}
                                    {sync.isError && (
                                        <p role="alert" className="po-gmail-message po-gmail-message--error">
                                            {getSafeErrorMessage(sync.error) || t('gmail.sync.error')}
                                        </p>
                                    )}
                                </section>
                            )}
                            {status?.lastSync && (
                                <section className="po-gmail-last-sync" aria-label={t('gmail.lastSync.title')}>
                                    <div className="po-gmail-section-heading">
                                        <strong>{t('gmail.lastSync.title')}</strong>
                                        <span className="po-gmail-run-state">
                                            {t(`gmail.lastSync.status.${status.lastSync.status}`)}
                                        </span>
                                    </div>
                                    <dl className="po-gmail-run-fields">
                                        <div>
                                            <dt>{t('gmail.lastSync.discovered')}</dt>
                                            <dd>{status.lastSync.messagesDiscovered}</dd>
                                        </div>
                                        <div>
                                            <dt>{t('gmail.lastSync.newMessages')}</dt>
                                            <dd>{status.lastSync.newMessages}</dd>
                                        </div>
                                        <div>
                                            <dt>{t('gmail.lastSync.pages')}</dt>
                                            <dd>{status.lastSync.pagesFetched}</dd>
                                        </div>
                                    </dl>
                                    {status.lastSync.errorMessage && (
                                        <p className="po-gmail-last-error">
                                            <AlertTriangle size={15} aria-hidden="true" />
                                            {status.lastSync.errorMessage}
                                        </p>
                                    )}
                                    <p className="po-gmail-help-text">{t('gmail.lastSync.discoveryOnly')}</p>
                                </section>
                            )}
                            {connected && (
                                <section className="po-gmail-disconnect-section">
                                    {!confirmDisconnect ? (
                                        <Button
                                            variant="secondary"
                                            size="sm"
                                            onPress={() => {
                                                disconnect.reset();
                                                setConfirmDisconnect(true);
                                            }}
                                        >
                                            <Unplug size={15} aria-hidden="true" />
                                            {t('gmail.manage.disconnect')}
                                        </Button>
                                    ) : (
                                        <div
                                            className="po-gmail-disconnect-confirm"
                                            role="group"
                                            aria-label={t('gmail.manage.disconnect')}
                                        >
                                            <p>
                                                <AlertTriangle size={17} aria-hidden="true" />
                                                {t('gmail.manage.disconnectNotice')}
                                            </p>
                                            <div className="po-gmail-confirm-actions">
                                                <Button
                                                    size="sm"
                                                    variant="secondary"
                                                    isDisabled={disconnect.isPending}
                                                    onPress={() => {
                                                        setConfirmDisconnect(false);
                                                        disconnect.reset();
                                                    }}
                                                >
                                                    {t('gmail.manage.cancel')}
                                                </Button>
                                                <Button
                                                    size="sm"
                                                    variant="danger"
                                                    isPending={disconnect.isPending}
                                                    isDisabled={disconnect.isPending}
                                                    onPress={() => void confirmDisconnection()}
                                                >
                                                    {t('gmail.manage.confirmDisconnect')}
                                                </Button>
                                            </div>
                                        </div>
                                    )}
                                    {disconnect.isError && (
                                        <p role="alert" className="po-gmail-message po-gmail-message--error">
                                            {getSafeErrorMessage(disconnect.error) ||
                                                t('gmail.manage.disconnectFailed')}
                                        </p>
                                    )}
                                </section>
                            )}
                        </Modal.Body>
                        <Modal.Footer className="po-gmail-modal-footer">
                            <Button variant="secondary" onPress={close} isDisabled={busy}>
                                {t('gmail.manage.close')}
                            </Button>
                        </Modal.Footer>
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </Modal>
    );
}
