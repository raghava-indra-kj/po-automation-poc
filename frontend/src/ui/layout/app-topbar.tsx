import { Link } from 'react-router';
import { APP_NAME } from '@/core/app-brand';
import { AppLogo } from '@/ui/components/app-logo';
import { AppHeaderActions } from './app-header-actions';

/** Shares the brand, integration controls, and profile across workspace and review. */
export function AppTopbar() {
    return (
        <header className="po-app-topbar">
            <div className="po-topbar-brand-region">
                <Link className="po-brand" to="/" aria-label={APP_NAME}>
                    <AppLogo />
                    <span className="po-brand-name">{APP_NAME}</span>
                </Link>
            </div>
            <AppHeaderActions />
        </header>
    );
}
