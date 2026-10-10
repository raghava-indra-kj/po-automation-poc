import { useEffect, useRef, useState } from 'react';
import { Button } from '@heroui/react';
import { ChevronDown, Mail, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { gmailConnectUrl } from '@/infra/api/po-automation/gmail';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { getSafeErrorMessage } from '@/ui/components/get-safe-error-message';
import { useGmailConnectionStatus, useGmailDisconnect, useGmailSync } from './gmail-management-queries';
import { gmailConnectionView, gmailSyncOutcome } from './gmail-presentation';
import './gmail.css';

export function GmailConnectionButton() {
    const { t } = useTranslation(commonNamespace);
    const [checkingAuthorization, setCheckingAuthorization] = useState(false);
    const [menuOpen, setMenuOpen] = useState(false);
    const container = useRef<HTMLDivElement>(null);
    const menuButton = useRef<HTMLButtonElement>(null);
    const gmail = useGmailConnectionStatus(checkingAuthorization);
    const state = gmailConnectionView(gmail.data, gmail.isPending, gmail.isError);
    const connected = state === 'connected';
    const sync = useGmailSync();
    const disconnect = useGmailDisconnect();
    const busy = sync.isPending || disconnect.isPending;

    useEffect(() => {
        if (!checkingAuthorization) return;
        if (connected) {
            setCheckingAuthorization(false);
            return;
        }
        const timeout = window.setTimeout(() => setCheckingAuthorization(false), 120_000);
        return () => window.clearTimeout(timeout);
    }, [checkingAuthorization, connected]);

    useEffect(() => {
        if (!menuOpen) return;
        function closeOutside(event: PointerEvent) {
            if (!container.current?.contains(event.target as Node)) setMenuOpen(false);
        }
        function escape(event: KeyboardEvent) {
            if (event.key === 'Escape') {
                setMenuOpen(false);
                menuButton.current?.focus();
            }
        }
        document.addEventListener('pointerdown', closeOutside);
        document.addEventListener('keydown', escape);
        return () => {
            document.removeEventListener('pointerdown', closeOutside);
            document.removeEventListener('keydown', escape);
        };
    }, [menuOpen]);

    const label = t(
        connected
            ? sync.isPending
                ? 'gmail.mailControl.syncing'
                : 'gmail.mailControl.sync'
            : state === 'reauth'
              ? 'gmail.mailControl.reconnect'
              : 'gmail.mailControl.connect',
    );
    return (
        <div className="po-mail-control" ref={container}>
            <div className="po-mail-control-buttons">
                <Button
                    variant="secondary"
                    size="md"
                    isPending={busy}
                    isDisabled={gmail.isPending || busy}
                    onPress={() => {
                        if (connected) {
                            disconnect.reset();
                            sync.mutate();
                        } else {
                            window.open(gmailConnectUrl(), '_blank', 'noopener,noreferrer');
                            setCheckingAuthorization(true);
                        }
                    }}
                >
                    {connected ? <RefreshCw size={16} aria-hidden="true" /> : <Mail size={16} aria-hidden="true" />}
                    {label}
                </Button>
                {connected && (
                    <button
                        ref={menuButton}
                        type="button"
                        className="po-mail-control-toggle"
                        aria-label={t('gmail.mailControl.options')}
                        aria-expanded={menuOpen}
                        aria-controls="mail-connection-options"
                        disabled={busy}
                        onClick={() => setMenuOpen(!menuOpen)}
                    >
                        <ChevronDown size={16} aria-hidden="true" />
                    </button>
                )}
            </div>
            {connected && menuOpen && (
                <div className="po-mail-control-menu" id="mail-connection-options">
                    <span className="po-mail-control-account">{gmail.data?.connection?.email}</span>
                    <button
                        type="button"
                        autoFocus
                        onClick={() => {
                            setMenuOpen(false);
                            sync.reset();
                            disconnect.mutate();
                            menuButton.current?.focus();
                        }}
                    >
                        {t('gmail.mailControl.disconnect')}
                    </button>
                </div>
            )}
            {checkingAuthorization && !connected && (
                <span role="status" className="po-mail-control-feedback">
                    {t('gmail.mailControl.authorizing')}
                </span>
            )}
            {sync.data && (
                <span role="status" className="po-mail-control-feedback">
                    {t(`gmail.sync.outcomes.${gmailSyncOutcome(sync.data)}`, { count: sync.data.newMessages })}
                </span>
            )}
            {(sync.isError || disconnect.isError || gmail.isError) && (
                <span role="alert" className="po-mail-control-feedback">
                    {getSafeErrorMessage(sync.error || disconnect.error || gmail.error) || t('gmail.mailControl.error')}
                </span>
            )}
        </div>
    );
}
