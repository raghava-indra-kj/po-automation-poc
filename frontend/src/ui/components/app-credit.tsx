import { useTranslation } from 'react-i18next';
import sentiacareLogo from '@/assets/sentiacare-logo.png';
import './app-credit.css';

export function AppCredit() {
    const { t } = useTranslation('common');
    return (
        <footer className="app-credit app-credit--landing">
            <span>{t('app.developedBy')}</span>
            <img className="app-credit-logo" src={sentiacareLogo} alt="Sentiacare" width={201} height={49} />
        </footer>
    );
}
