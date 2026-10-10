import { FileCheck2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { AppHeaderActions } from './app-header-actions';

/** Shares the brand, integration controls, and profile across workspace and review. */
export function AppTopbar() {
    const { t } = useTranslation(commonNamespace);

    return (
        <header className="po-app-topbar">
            <div className="po-topbar-brand-region">
                <Link className="po-brand" to="/purchase-orders" aria-label={t('app.name')}>
                    <span className="po-brand-mark" aria-hidden="true">
                        <FileCheck2 size={19} strokeWidth={1.8} />
                    </span>
                    <span className="po-brand-name">{t('app.name')}</span>
                </Link>
            </div>
            <AppHeaderActions />
        </header>
    );
}
