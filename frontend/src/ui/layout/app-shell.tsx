import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { AppNavigationRail } from './app-navigation-rail';
import { AppTopbar } from './app-topbar';

/** A fixed navigation rail leaves the workspace available at every screen size. */
export function AppShell() {
    const { t } = useTranslation(commonNamespace);

    return (
        <div className="po-app-shell">
            <a className="po-skip-link" href="#po-main-content">
                {t('navigation.skipToContent')}
            </a>
            <AppTopbar />
            <div className="po-workspace-frame" aria-hidden="true" />
            <AppNavigationRail />
            <main id="po-main-content" className="po-app-main" tabIndex={-1}>
                <Outlet />
            </main>
        </div>
    );
}
