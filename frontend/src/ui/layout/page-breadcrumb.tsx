import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { getPageBreadcrumb } from './navigation';

export function PageBreadcrumb() {
    const { t } = useTranslation(commonNamespace);
    const { pathname } = useLocation();
    const breadcrumb = getPageBreadcrumb(pathname);

    return (
        <nav className="po-page-breadcrumb" aria-label={t('navigation.breadcrumb')}>
            <Link to="/purchase-orders">{t('app.workspace')}</Link>
            <ChevronRight size={12} aria-hidden="true" />
            {breadcrumb.parent && (
                <>
                    <Link to={breadcrumb.parent.to}>{t(breadcrumb.parent.titleKey)}</Link>
                    <ChevronRight size={12} aria-hidden="true" />
                </>
            )}
            <span aria-current="page">{t(breadcrumb.titleKey)}</span>
        </nav>
    );
}
