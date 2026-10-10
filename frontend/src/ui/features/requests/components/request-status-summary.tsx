import { useTranslation } from 'react-i18next';
import type { RequestStatus } from '@/infra/api/po-automation/contracts/common';
import { commonNamespace } from '@/infra/i18n/namespaces';

export type SummaryCounts = {
    all: number | undefined;
    review: number | undefined;
    processing: number | undefined;
    failed: number | undefined;
};

type RequestStatusSummaryProps = {
    counts: SummaryCounts;
    selectedStatus: RequestStatus | undefined;
    onSelectStatus: (status: RequestStatus | undefined) => void;
};

/** Summary controls use real backend totals scoped to the current source/search filters. */
export function RequestStatusSummary({ counts, selectedStatus, onSelectStatus }: RequestStatusSummaryProps) {
    const { t } = useTranslation(commonNamespace);
    const options = [
        { key: 'all', status: undefined, label: t('requests.summary.all'), count: counts.all },
        { key: 'review', status: 'PENDING_REVIEW' as const, label: t('requests.summary.review'), count: counts.review },
        {
            key: 'processing',
            status: 'PROCESSING' as const,
            label: t('requests.summary.processing'),
            count: counts.processing,
        },
        { key: 'failed', status: 'FAILED' as const, label: t('requests.summary.failed'), count: counts.failed },
    ];

    return (
        <div className="po-list-status-tabs" role="group" aria-label={t('requests.summary.title')}>
            {options.map(({ key, status, label, count }) => (
                <button
                    key={key}
                    type="button"
                    className={`po-list-status-tab po-list-status-tab--${key}`}
                    aria-pressed={selectedStatus === status}
                    aria-label={`${label} ${count ?? t('requests.summary.unavailable')}`}
                    onClick={() => onSelectStatus(status)}
                >
                    <span>{key === 'all' ? t('lists.all') : label}</span>
                    <span
                        className="po-list-count"
                        aria-label={count === undefined ? t('requests.summary.unavailable') : undefined}
                    >
                        {count ?? '—'}
                    </span>
                </button>
            ))}
        </div>
    );
}
