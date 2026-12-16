import { Button } from '@heroui/react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';

/** Preserve a previously loaded result while a background refresh temporarily fails. */
export function QueryRefreshNotice({ onRetry }: { onRetry: () => void }) {
    const { t } = useTranslation(commonNamespace);

    return (
        <div className="po-query-refresh-notice" role="alert">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>{t('feedback.refreshFailed')}</span>
            <Button size="sm" variant="secondary" onPress={onRetry}>
                <RefreshCw size={14} aria-hidden="true" />
                {t('feedback.retry')}
            </Button>
        </div>
    );
}
