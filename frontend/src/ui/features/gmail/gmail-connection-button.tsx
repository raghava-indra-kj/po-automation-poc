import { useEffect, useRef, useState } from 'react';
import { Button, Popover } from '@heroui/react';
import {
    CircleCheck,
    CircleX,
    ChevronDown,
    LoaderCircle,
    Mail,
    RefreshCw,
    TriangleAlert,
    Unplug,
    X,
} from 'lucide-react';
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
    const [feedbackDismissed, setFeedbackDismissed] = useState(false);
    const container = useRef<HTMLDivElement>(null);
    const feedbackPanel = useRef<HTMLElement>(null);
    const accountPanel = useRef<HTMLElement>(null);
    const actionButton = useRef<HTMLButtonElement>(null);
    const menuButton = useRef<HTMLButtonElement>(null);
    const gmail = useGmailConnectionStatus(checkingAuthorization);
    const state = gmailConnectionView(gmail.data, gmail.isPending, gmail.isError);
    const connected = state === 'connected';
    const sync = useGmailSync();
    const disconnect = useGmailDisconnect();
    const busy = sync.isPending || disconnect.isPending;
    const error = sync.error || disconnect.error || gmail.error;
    const outcome = sync.data ? gmailSyncOutcome(sync.data) : undefined;
    const authorizing = checkingAuthorization && !connected;
    const feedback = error
        ? { kind: 'error', message: getSafeErrorMessage(error) || t('gmail.mailControl.error'), Icon: CircleX }
        : authorizing
          ? { kind: 'pending', message: t('gmail.mailControl.authorizing'), Icon: LoaderCircle }
          : outcome && sync.data
            ? {
                  kind:
                      outcome === 'partial'
                          ? 'warning'
                          : outcome === 'failed'
                            ? 'error'
                            : outcome === 'running'
                              ? 'pending'
                              : 'success',
                  message: t(`gmail.sync.outcomes.${outcome}`, { count: sync.data.newMessages }),
                  Icon:
                      outcome === 'partial'
                          ? TriangleAlert
                          : outcome === 'failed'
                            ? CircleX
                            : outcome === 'running'
                              ? LoaderCircle
                              : CircleCheck,
              }
            : null;
    const feedbackOpen = feedback !== null && !feedbackDismissed && !menuOpen;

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
        if (!menuOpen && !feedbackOpen) return;
        function escape(event: KeyboardEvent) {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            setMenuOpen(false);
            setFeedbackDismissed(true);
            (menuOpen ? menuButton : actionButton).current?.focus();
        }
        function closeOutside(event: PointerEvent) {
            const target = event.target as Node;
            if (
                container.current?.contains(target) ||
                feedbackPanel.current?.contains(target) ||
                accountPanel.current?.contains(target)
            )
                return;
            setMenuOpen(false);
            setFeedbackDismissed(true);
        }
        document.addEventListener('keydown', escape, true);
        document.addEventListener('pointerdown', closeOutside);
        return () => {
            document.removeEventListener('keydown', escape, true);
            document.removeEventListener('pointerdown', closeOutside);
        };
    }, [menuOpen, feedbackOpen]);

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
                    ref={actionButton}
                    variant="secondary"
                    size="md"
                    isPending={busy}
                    isDisabled={gmail.isPending || busy}
                    onPress={() => {
                        setMenuOpen(false);
                        setFeedbackDismissed(false);
                        sync.reset();
                        disconnect.reset();
                        if (connected) {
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
                        aria-haspopup="dialog"
                        aria-controls="mail-connection-options"
                        disabled={busy}
                        onClick={() => {
                            setFeedbackDismissed(true);
                            setMenuOpen(!menuOpen);
                        }}
                    >
                        <ChevronDown size={16} aria-hidden="true" />
                    </button>
                )}
            </div>
            <Popover.Content
                ref={accountPanel}
                triggerRef={menuButton}
                isOpen={connected && menuOpen}
                onOpenChange={setMenuOpen}
                isNonModal
                placement="bottom end"
                offset={8}
                className="popover po-mail-control-menu"
            >
                <Popover.Arrow />
                <Popover.Dialog
                    id="mail-connection-options"
                    aria-label={t('gmail.mailControl.options')}
                    className="popover__dialog po-mail-control-menu-body"
                >
                    <div className="po-mail-control-account">
                        <CircleCheck size={20} aria-hidden="true" className="po-mail-control-feedback-icon--success" />
                        <div className="po-mail-control-account-copy">
                            <strong>{t('gmail.mailControl.connected')}</strong>
                            <span>{gmail.data?.connection?.email}</span>
                        </div>
                        <button
                            type="button"
                            className="po-mail-control-feedback-close"
                            aria-label={t('gmail.mailControl.closeOptions')}
                            onClick={() => {
                                setMenuOpen(false);
                                menuButton.current?.focus();
                            }}
                        >
                            <X size={16} aria-hidden="true" />
                        </button>
                    </div>
                    <div className="po-mail-control-menu-actions">
                        <button
                            type="button"
                            className="po-mail-control-disconnect"
                            onClick={() => {
                                setMenuOpen(false);
                                setFeedbackDismissed(false);
                                sync.reset();
                                disconnect.mutate();
                                actionButton.current?.focus();
                            }}
                        >
                            <Unplug size={16} aria-hidden="true" />
                            {t('gmail.mailControl.disconnect')}
                        </button>
                    </div>
                </Popover.Dialog>
            </Popover.Content>
            <Popover.Content
                ref={feedbackPanel}
                triggerRef={actionButton}
                isOpen={feedbackOpen}
                onOpenChange={(open) => {
                    if (!open) setFeedbackDismissed(true);
                }}
                isNonModal
                placement="bottom end"
                offset={8}
                className="popover po-mail-control-feedback"
            >
                <Popover.Arrow />
                <div role="group" aria-label={t('gmail.mailControl.status')} className="po-mail-control-feedback-body">
                    {feedback && (
                        <>
                            <feedback.Icon
                                size={20}
                                aria-hidden="true"
                                className={`po-mail-control-feedback-icon po-mail-control-feedback-icon--${feedback.kind}`}
                            />
                            <p role={feedback.kind === 'error' ? 'alert' : 'status'}>{feedback.message}</p>
                            <button
                                type="button"
                                className="po-mail-control-feedback-close"
                                aria-label={t('gmail.mailControl.dismiss')}
                                onClick={() => {
                                    setFeedbackDismissed(true);
                                    actionButton.current?.focus();
                                }}
                            >
                                <X size={16} aria-hidden="true" />
                            </button>
                        </>
                    )}
                </div>
            </Popover.Content>
        </div>
    );
}
