import { useEffect, useRef, useState } from 'react';
import { Button, Popover } from '@heroui/react';
import { ChevronDown, CircleCheck, CircleX, Mail, RefreshCw, TriangleAlert, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';
import type { MailStatus } from '@/infra/api/po-automation/contracts/mail';
import { getSafeErrorMessage } from '@/ui/components/get-safe-error-message';
import { formatIssueTimestamp } from '@/ui/features/processing/processing-format';
import { useMailStatus, useMailSync } from './mail-queries';
import { lastSyncFailure, mailView } from './mail-presentation';
import './mail.css';

type Feedback = { kind: 'success' | 'warning' | 'error'; message: string; settings?: string[] };

function LastSync({ status }: { status: MailStatus }) {
    const { t } = useTranslation(commonNamespace);
    const last = status.lastSync;
    if (!last) return <span>{t('mail.control.neverSynced')}</span>;
    if (last.status === 'FAILED') {
        return (
            <span>{t('mail.control.lastSyncFailed', { message: last.errorMessage ?? t('mail.control.error') })}</span>
        );
    }
    if (!last.finishedAt) return <span>{t('mail.control.syncRunning')}</span>;
    const { date, time } = formatIssueTimestamp(last.finishedAt);
    return <span>{t('mail.control.lastSync', { date, time, count: last.newMessages })}</span>;
}

/** Incoming orders are read from one mailbox set in the backend .env; this only starts a sync. */
export function MailSyncButton() {
    const { t } = useTranslation(commonNamespace);
    const [menuOpen, setMenuOpen] = useState(false);
    const [feedback, setFeedback] = useState<Feedback | null>(null);
    const container = useRef<HTMLDivElement>(null);
    const feedbackPanel = useRef<HTMLElement>(null);
    const detailsPanel = useRef<HTMLElement>(null);
    const actionButton = useRef<HTMLButtonElement>(null);
    const menuButton = useRef<HTMLButtonElement>(null);
    const status = useMailStatus();
    const view = mailView(status.data, status.isPending, status.isError);
    const ready = view === 'ready';
    const sync = useMailSync();
    const feedbackOpen = feedback !== null && !menuOpen;

    useEffect(() => {
        if (!menuOpen && !feedbackOpen) return;
        function escape(event: KeyboardEvent) {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            setMenuOpen(false);
            setFeedback(null);
            (menuOpen ? menuButton : actionButton).current?.focus();
        }
        function closeOutside(event: PointerEvent) {
            const target = event.target as Node;
            if (
                container.current?.contains(target) ||
                feedbackPanel.current?.contains(target) ||
                detailsPanel.current?.contains(target)
            )
                return;
            setMenuOpen(false);
            setFeedback(null);
        }
        document.addEventListener('keydown', escape, true);
        document.addEventListener('pointerdown', closeOutside);
        return () => {
            document.removeEventListener('keydown', escape, true);
            document.removeEventListener('pointerdown', closeOutside);
        };
    }, [menuOpen, feedbackOpen]);

    function start() {
        setMenuOpen(false);
        setFeedback(null);
        if (view === 'notConfigured') {
            setFeedback({
                kind: 'warning',
                message: t('mail.control.notConfigured'),
                settings: status.data?.missingSettings ?? [],
            });
            return;
        }
        if (view === 'unavailable') {
            setFeedback({ kind: 'error', message: t('mail.control.unavailable') });
            return;
        }
        sync.mutate(undefined, {
            onSuccess: (result) =>
                setFeedback({ kind: 'success', message: t('mail.outcomes.success', { count: result.newMessages }) }),
            onError: async (error) => {
                // The status is refreshed first, so the recorded failure explains a server error.
                const refreshed = await status.refetch();
                setFeedback({
                    kind: 'error',
                    message: getSafeErrorMessage(error) ?? lastSyncFailure(refreshed.data) ?? t('mail.control.error'),
                });
            },
        });
    }

    const FeedbackIcon =
        feedback?.kind === 'success' ? CircleCheck : feedback?.kind === 'warning' ? TriangleAlert : CircleX;
    return (
        <div className="po-mail-control" ref={container}>
            <div className="po-mail-control-buttons">
                <Button
                    ref={actionButton}
                    variant="secondary"
                    size="md"
                    isPending={sync.isPending}
                    isDisabled={view === 'loading' || sync.isPending}
                    onPress={start}
                >
                    {ready ? <RefreshCw size={16} aria-hidden="true" /> : <Mail size={16} aria-hidden="true" />}
                    {t(sync.isPending ? 'mail.control.syncing' : 'mail.control.sync')}
                </Button>
                {ready && (
                    <button
                        ref={menuButton}
                        type="button"
                        className="po-mail-control-toggle"
                        aria-label={t('mail.control.options')}
                        aria-expanded={menuOpen}
                        aria-haspopup="dialog"
                        aria-controls="mail-options"
                        disabled={sync.isPending}
                        onClick={() => {
                            setFeedback(null);
                            setMenuOpen(!menuOpen);
                        }}
                    >
                        <ChevronDown size={16} aria-hidden="true" />
                    </button>
                )}
            </div>
            <Popover.Content
                ref={detailsPanel}
                triggerRef={menuButton}
                isOpen={ready && menuOpen}
                onOpenChange={setMenuOpen}
                isNonModal
                placement="bottom end"
                offset={8}
                className="popover po-mail-control-menu"
            >
                <Popover.Arrow />
                <Popover.Dialog
                    id="mail-options"
                    aria-label={t('mail.control.options')}
                    className="popover__dialog po-mail-control-menu-body"
                >
                    {status.data && (
                        <div className="po-mail-control-account">
                            <Mail size={20} aria-hidden="true" className="po-mail-control-account-icon" />
                            <div className="po-mail-control-account-copy">
                                <strong>{status.data.address}</strong>
                                <span>{t('mail.control.mailbox', { folder: status.data.folder })}</span>
                                <LastSync status={status.data} />
                            </div>
                            <button
                                type="button"
                                className="po-mail-control-feedback-close"
                                aria-label={t('mail.control.closeOptions')}
                                onClick={() => {
                                    setMenuOpen(false);
                                    menuButton.current?.focus();
                                }}
                            >
                                <X size={16} aria-hidden="true" />
                            </button>
                        </div>
                    )}
                </Popover.Dialog>
            </Popover.Content>
            <Popover.Content
                ref={feedbackPanel}
                triggerRef={actionButton}
                isOpen={feedbackOpen}
                onOpenChange={(open) => {
                    if (!open) setFeedback(null);
                }}
                isNonModal
                placement="bottom end"
                offset={8}
                className="popover po-mail-control-feedback"
            >
                <Popover.Arrow />
                <div role="group" aria-label={t('mail.control.status')} className="po-mail-control-feedback-body">
                    {feedback && (
                        <>
                            <FeedbackIcon
                                size={20}
                                aria-hidden="true"
                                className={`po-mail-control-feedback-icon po-mail-control-feedback-icon--${feedback.kind}`}
                            />
                            <div
                                className="po-mail-control-feedback-copy"
                                role={feedback.kind === 'success' ? 'status' : 'alert'}
                            >
                                <p>{feedback.message}</p>
                                {feedback.settings && feedback.settings.length > 0 && (
                                    <ul className="po-mail-control-settings">
                                        {feedback.settings.map((setting) => (
                                            <li key={setting}>
                                                <code>{setting}</code>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                            <button
                                type="button"
                                className="po-mail-control-feedback-close"
                                aria-label={t('mail.control.dismiss')}
                                onClick={() => {
                                    setFeedback(null);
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
