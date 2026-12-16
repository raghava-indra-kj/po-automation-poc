import { useState } from 'react';
import { Avatar, Tooltip } from '@heroui/react';
import { DatabaseBackup, Download, ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { poApiUrl } from '@/infra/api/po-automation/client';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { DemoResetDialog } from '@/ui/features/demo/demo-reset-dialog';

// This is a display-only demo profile until authentication is introduced.
const demoUser = { name: 'Administrator', email: 'admin@gmail.com', initials: 'AD' };

export function AppHeaderActions() {
    const { t } = useTranslation(commonNamespace);
    const navigate = useNavigate();
    const [demoOpen, setDemoOpen] = useState(false);

    return (
        <>
            <div className="po-header-actions">
                <Link
                    to="/order-request"
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Contact Page"
                    className="po-header-contact-link"
                >
                    <ExternalLink size={15} aria-hidden="true" />
                    <span>Contact Page</span>
                </Link>
                <Tooltip delay={250} closeDelay={0}>
                    <Tooltip.Trigger<'a'>
                        render={(props) => <a {...props} />}
                        className="po-header-icon-button"
                        href={poApiUrl('/demo/purchase-orders.zip')}
                        download="purchase-orders.zip"
                        aria-label={t('demo.download')}
                    >
                        <Download size={17} strokeWidth={1.8} aria-hidden="true" />
                    </Tooltip.Trigger>
                    <Tooltip.Content placement="bottom" offset={8} className="po-shell-tooltip">
                        {t('demo.download')}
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
                <div className="po-header-profile" aria-label={`${demoUser.name}, ${demoUser.email}`}>
                    <Avatar className="po-header-avatar" aria-hidden="true">
                        <Avatar.Fallback>{demoUser.initials}</Avatar.Fallback>
                    </Avatar>
                    <span className="po-header-profile-copy">
                        <strong>{demoUser.name}</strong>
                        <span>{demoUser.email}</span>
                    </span>
                </div>
            </div>
            <DemoResetDialog
                isOpen={demoOpen}
                onOpenChange={setDemoOpen}
                onCompleted={() => navigate('/requests', { replace: true })}
            />
        </>
    );
}
