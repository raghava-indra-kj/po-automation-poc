import logo from '@/assets/po-automation-logo.webp';
import './app-logo.css';

/** The approved document-scanning mark. The enclosing brand link supplies its accessible name. */
export function AppLogo() {
    return <img className="app-logo" src={logo} width={44} height={44} alt="" aria-hidden="true" />;
}
