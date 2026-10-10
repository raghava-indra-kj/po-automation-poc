import { useCallback, useEffect, useState } from 'react';
import { Avatar, Tooltip } from '@heroui/react';
import { DatabaseBackup, Mail } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { GmailManagementDialog } from '@/ui/features/gmail/gmail-management-dialog';
import { DemoResetDialog } from '@/ui/features/demo/demo-reset-dialog';
import { useGmailConnectionStatus } from '@/ui/features/gmail/gmail-management-queries';
import { gmailConnectionView } from '@/ui/features/gmail/gmail-presentation';

// This is a display-only demo profile until authentication is introduced.
const demoUser = { name: 'Raghavendra K J', initials: 'RKJ' };

export function AppHeaderActions() {
    const { t } = useTranslation(commonNamespace);
    const navigate = useNavigate();
    const [gmailOpen, setGmailOpen] = useState(false);
    const [demoOpen, setDemoOpen] = useState(false);
    const [checkingAuthorization, setCheckingAuthorization] = useState(false);
    const stopAuthorizationCheck = useCallback(() => setCheckingAuthorization(false), []);
    const gmail = useGmailConnectionStatus(gmailOpen && checkingAuthorization);
    const gmailState = gmailConnectionView(gmail.data, gmail.isPending, gmail.isError);
    const gmailLabel = t(`gmail.sidebarState.${gmailState}`);

    // A cancelled OAuth flow must not cause indefinite rapid polling.
    useEffect(() => {
        if (!checkingAuthorization) return;
        const timeout = window.setTimeout(stopAuthorizationCheck, 120_000);
        return () => window.clearTimeout(timeout);
    }, [checkingAuthorization, stopAuthorizationCheck]);

    return (
        <>
            <div className="po-header-actions">
                <Tooltip delay={250} closeDelay={0}>
                    <Tooltip.Trigger<'button'>
                        render={(props) => <button {...props} type="button" />}
                        className="po-header-gmail"
                        onClick={() => setGmailOpen(true)}
                        aria-label={t('gmail.manage.open')}
                    >
                        <span className="po-header-gmail-icon" aria-hidden="true">
                            <Mail size={17} strokeWidth={1.8} />
                            <span className="po-gmail-status-dot" data-state={gmailState} />
                        </span>
                        <span className="po-header-gmail-label">{t('sources.gmail')}</span>
                        <span className="po-header-gmail-state">{gmailLabel}</span>
                    </Tooltip.Trigger>
                    <Tooltip.Content placement="bottom" offset={8} className="po-shell-tooltip">
                        {t('gmail.manage.open')} · {gmailLabel}
                        {gmailState === 'connected' && gmail.data?.connection?.email && (
                            <span className="po-header-tooltip-email">{gmail.data.connection.email}</span>
                        )}
                    </Tooltip.Content>
                </Tooltip>
                <Tooltip delay={250} closeDelay={0}>
                    <Tooltip.Trigger<'button'>
                        render={(props) => <button {...props} type="button" />}
                        className="po-header-icon-button"
                        onClick={() => setDemoOpen(true)}
                        aria-label={t('demo.reset.open')}
                    >
                        <DatabaseBackup size={17} strokeWidth={1.8} aria-hidden="true" />
                    </Tooltip.Trigger>
                    <Tooltip.Content placement="bottom" offset={8} className="po-shell-tooltip">
                        {t('demo.reset.open')}
                    </Tooltip.Content>
                </Tooltip>
                <div className="po-header-profile" aria-label={`${demoUser.name}, ${t('app.demoRole')}`}>
                    <Avatar className="po-header-avatar" aria-hidden="true">
                        <Avatar.Fallback>{demoUser.initials}</Avatar.Fallback>
                    </Avatar>
                    <span className="po-header-profile-copy">
                        <strong>{demoUser.name}</strong>
                        <span>{t('app.demoRole')}</span>
                    </span>
                </div>
            </div>
            <GmailManagementDialog
                isOpen={gmailOpen}
                onOpenChange={setGmailOpen}
                status={gmail.data}
                isLoading={gmail.isPending}
                isError={gmail.isError}
                error={gmail.error}
                isCheckingAuthorization={checkingAuthorization}
                onBeginAuthorization={() => setCheckingAuthorization(true)}
                onStopAuthorizationCheck={stopAuthorizationCheck}
                onRefreshStatus={() => void gmail.refetch()}
            />
            <DemoResetDialog
                isOpen={demoOpen}
                onOpenChange={setDemoOpen}
                onCompleted={() => navigate('/requests', { replace: true })}
            />
        </>
    );
}
