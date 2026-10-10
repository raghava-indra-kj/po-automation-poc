import { Button } from '@heroui/react';
import { AlertCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getSafeErrorMessage } from './get-safe-error-message';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { cn } from '@/ui/core/cn';

type ErrorStateProps = { error: unknown; onRetry?: () => void; className?: string };

/** Compact failure state for API-backed screens; retry is only rendered if actionable. */
export function ErrorState({ error, onRetry, className }: ErrorStateProps) {
    const { t } = useTranslation(commonNamespace);
    const safeDetail = getSafeErrorMessage(error);

    return (
        <div className={cn('po-feedback-state po-feedback-state-error', className)} role="alert">
            <span className="po-feedback-state-icon" aria-hidden="true">
                <AlertCircle size={20} />
            </span>
            <h3 className="po-feedback-state-title">{t('feedback.errorTitle')}</h3>
            <p className="po-feedback-state-description">{safeDetail || t('feedback.errorDescription')}</p>
            {onRetry && (
                <div className="po-feedback-state-action">
                    <Button size="sm" variant="secondary" onPress={onRetry}>
                        {t('feedback.retry')}
                    </Button>
                </div>
            )}
        </div>
    );
}
