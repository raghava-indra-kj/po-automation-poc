import { useEffect, useState } from 'react';
import { Button, Spinner } from '@heroui/react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { checkRequestDuplicate } from '@/infra/api/po-automation/requests';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { poQueryKeys } from '@/ui/query/po-query-keys';
import './request-duplicate-banner.css';

type Props = { requestId: string; customerName: string | null; poNumber: string | null };

export function RequestDuplicateBanner({ requestId, customerName, poNumber }: Props) {
    const { t } = useTranslation(commonNamespace);
    const identity = {
        customerName: (customerName ?? '').trim().toLowerCase(),
        poNumber: (poNumber ?? '').trim().toLowerCase(),
    };
    const key = JSON.stringify([requestId, identity.customerName, identity.poNumber]);
    const [settledKey, setSettledKey] = useState(key);
    useEffect(() => {
        const timer = window.setTimeout(() => setSettledKey(key), 500);
        return () => window.clearTimeout(timer);
    }, [key]);
    const valid = Boolean(
        identity.customerName &&
        identity.poNumber &&
        identity.customerName.length <= 255 &&
        identity.poNumber.length <= 100,
    );
    const ready = valid && key === settledKey;
    const query = useQuery({
        // Use the current draft as the key so edits immediately detach and cancel the previous lookup.
        queryKey: poQueryKeys.requests.duplicateCheck(requestId, identity),
        queryFn: ({ signal }) => checkRequestDuplicate(requestId, identity, signal),
        enabled: ready,
        retry: false,
        staleTime: 0,
        refetchOnMount: 'always',
        refetchOnWindowFocus: 'always',
    });

    if (!ready) return null;
    if (query.isError) {
        return (
            <div className="po-review-duplicate-banner is-error" role="alert">
                <AlertTriangle size={16} aria-hidden="true" />
                <span>{t('review.decision.duplicate.checkFailed')}</span>
                <Button size="sm" variant="tertiary" isDisabled={query.isFetching} onPress={() => void query.refetch()}>
                    {t('review.decision.duplicate.retry')}
                </Button>
            </div>
        );
    }
    if (query.isPending) {
        return (
            <div className="po-review-duplicate-banner is-checking" role="status">
                <Spinner size="sm" aria-hidden="true" />
                <span>{t('review.decision.duplicate.checking')}</span>
            </div>
        );
    }
    const order = query.data?.existingOrder;
    if (!order) return null;
    return (
        <div className="po-review-duplicate-banner" role="status" aria-label={t('review.decision.duplicate.title')}>
            <AlertTriangle size={16} aria-hidden="true" />
            <span>{t('review.decision.duplicate.title')}</span>
            <Link to={`/purchase-orders/${order.id}`} target="_blank" rel="noopener noreferrer">
                {t('review.decision.duplicate.view')}
                <ExternalLink size={14} aria-hidden="true" />
            </Link>
        </div>
    );
}
