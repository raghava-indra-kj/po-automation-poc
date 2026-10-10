import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { RequestList } from '@/infra/api/po-automation/contracts/requests';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { ExpandableListTable, type ListTableToolbar } from '@/ui/components/list/expandable-list-table';
import { BuyerIdentity } from '@/ui/components/list/buyer-identity';
import { ListRowAction } from '@/ui/components/list/list-row-action';
import { SourceBadge } from '@/ui/components/source-badge';
import { StatusChip } from '@/ui/components/status-chip';
import { formatRequestAmount, formatRequestReceivedAt, getRequestIdentity } from '../requests-format';

export function RequestsTable({
    data,
    isLoading,
    hasFilters,
    onPageChange,
    onPageSizeChange,
    toolbar,
    error,
}: {
    data: RequestList | undefined;
    isLoading: boolean;
    hasFilters: boolean;
    onPageChange: (page: number) => void;
    onPageSizeChange: (size: number) => void;
    toolbar?: ListTableToolbar;
    error?: ReactNode;
}) {
    const { t } = useTranslation(commonNamespace);
    return (
        <ExpandableListTable
            toolbar={toolbar}
            error={error}
            kind="requests"
            label={t('requests.table.label')}
            data={data}
            isLoading={isLoading}
            emptyTitle={t(hasFilters ? 'requests.table.noMatchesTitle' : 'requests.table.emptyTitle')}
            emptyDescription={t(hasFilters ? 'requests.table.noMatchesDescription' : 'requests.table.emptyDescription')}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
            columns={[
                { id: 'reference', label: t('lists.poReference'), className: 'po-list-reference-column' },
                { id: 'buyer', label: t('lists.buyer'), className: 'po-list-buyer-column' },
                { id: 'source', label: t('requests.table.source') },
                { id: 'received', label: t('requests.table.received') },
                { id: 'amount', label: t('requests.table.amount'), className: 'po-list-numeric' },
                { id: 'status', label: t('requests.table.status') },
                { id: 'action', label: t('requests.table.action'), className: 'po-list-action-column' },
            ]}
            rows={(data?.items ?? []).map((request) => {
                const identity = getRequestIdentity(request);
                const date = formatRequestReceivedAt(request.receivedAt);
                return {
                    id: request.id,
                    label: identity.title,
                    itemCount: request.itemCount,
                    cells: [
                        <div key="identity" className="po-list-identity-copy">
                            <Link className="po-list-po-number" to={`/requests/${request.id}`}>
                                {request.poNumber?.trim() || `#REQ-${request.id}`}
                            </Link>
                        </div>,
                        <BuyerIdentity
                            key="buyer"
                            name={identity.title}
                            subtitle={request.originalFilename?.trim() || identity.subtitle}
                            to={`/requests/${request.id}`}
                        />,
                        <SourceBadge key="source" source={request.source} />,
                        <div key="received" className="po-list-date">
                            <span>{date.date}</span>
                            <small>{date.time}</small>
                        </div>,
                        <strong key="amount" className="po-list-amount">
                            {formatRequestAmount(request.grandTotal, request.currency)}
                        </strong>,
                        <StatusChip key="status" status={request.status} />,
                        <ListRowAction
                            key="action"
                            to={`/requests/${request.id}`}
                            review={request.status === 'PENDING_REVIEW'}
                            label={t(
                                request.status === 'PENDING_REVIEW' ? 'requests.table.review' : 'requests.table.view',
                            )}
                        />,
                    ],
                };
            })}
        />
    );
}
