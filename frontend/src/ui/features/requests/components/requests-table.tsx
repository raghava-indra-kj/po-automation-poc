import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { RequestList } from '@/infra/api/po-automation/contracts/requests';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { ExpandableListTable, type ListTableToolbar, type ListSort } from '@/ui/components/list/expandable-list-table';
import { BuyerIdentity } from '@/ui/components/list/buyer-identity';
import { ListRowAction } from '@/ui/components/list/list-row-action';
import { formatOrderDate } from '@/ui/features/purchase-orders/orders-format';
import { RequestSourceBadge } from './request-source-badge';
import { StatusChip } from '@/ui/components/status-chip';
import { formatRequestAmount, formatRequestReceivedAt, getRequestIdentity } from '../requests-format';

export function RequestsTable({
    data,
    isLoading,
    hasFilters,
    onPageChange,
    toolbar,
    error,
    sort,
    onSortChange,
}: {
    data: RequestList | undefined;
    isLoading: boolean;
    hasFilters: boolean;
    onPageChange: (page: number) => void;
    toolbar?: ListTableToolbar;
    error?: ReactNode;
    sort?: ListSort;
    onSortChange: (sort: ListSort | undefined) => void;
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
            onPageChange={onPageChange}
            sort={sort}
            defaultSort={{ column: 'receivedAt', direction: 'descending' }}
            onSortChange={onSortChange}
            columns={[
                {
                    id: 'reference',
                    label: t('lists.poReference'),
                    className: 'po-list-reference-column',
                    sortKey: 'poNumber',
                },
                { id: 'buyer', label: t('lists.buyer'), className: 'po-list-buyer-column', sortKey: 'buyerName' },
                { id: 'items', label: t('orders.table.items'), className: 'po-list-items-column', isItemCount: true },
                {
                    id: 'amount',
                    label: t('requests.table.amount'),
                    className: 'po-list-numeric',
                    sortKey: 'grandTotal',
                },
                {
                    id: 'delivery',
                    label: t('orders.table.requestedDelivery'),
                    className: 'po-list-delivery-column',
                    sortKey: 'requestedDeliveryDate',
                },
                {
                    id: 'received',
                    label: t('requests.table.received'),
                    className: 'po-list-date-column',
                    sortKey: 'receivedAt',
                },
                {
                    id: 'status',
                    label: t('requests.table.status'),
                    className: 'po-list-status-column',
                    sortKey: 'status',
                },
                {
                    id: 'source',
                    label: t('requests.table.source'),
                    className: 'po-list-source-column',
                    sortKey: 'source',
                },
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
                            <Link
                                className="po-list-po-number"
                                to={`/requests/${request.reference}`}
                                title={request.poNumber?.trim() || request.reference}
                            >
                                {request.poNumber?.trim() || request.reference}
                            </Link>
                        </div>,
                        <BuyerIdentity
                            key="buyer"
                            name={identity.title}
                            subtitle=""
                            to={`/requests/${request.reference}`}
                        />,
                        request.itemCount,
                        <div key="amount" className="po-list-money">
                            <strong className="po-list-amount">{formatRequestAmount(request.grandTotal)}</strong>
                        </div>,
                        <div key="delivery" className="po-list-date">
                            {request.requestedDeliveryDate ? formatOrderDate(request.requestedDeliveryDate) : '—'}
                        </div>,
                        <div key="received" className="po-list-date">
                            <span>{date.date}</span>
                            <small>{date.time}</small>
                        </div>,
                        <StatusChip key="status" status={request.status} />,
                        <RequestSourceBadge key="source" source={request.source} filename={request.originalFilename} />,
                        <ListRowAction
                            key="action"
                            to={`/requests/${request.reference}`}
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
