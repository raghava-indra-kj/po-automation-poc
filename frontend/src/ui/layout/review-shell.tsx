import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { AppTopbar } from './app-topbar';

/** The review screen uses the entire available workspace without sidebar navigation. */
export function ReviewShell() {
    const { t } = useTranslation(commonNamespace);

    return (
        <div className="po-review-shell">
            <a className="po-skip-link" href="#po-main-content">
                {t('navigation.skipToContent')}
            </a>
            <AppTopbar />
            <main id="po-main-content" className="po-review-main" tabIndex={-1}>
                <Outlet />
            </main>
        </div>
    );
}
