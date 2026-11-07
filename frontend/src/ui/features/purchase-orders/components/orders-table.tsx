import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { OrderList } from '@/infra/api/po-automation/contracts/orders';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { ExpandableListTable, type ListTableToolbar, type ListSort } from '@/ui/components/list/expandable-list-table';
import { BuyerIdentity } from '@/ui/components/list/buyer-identity';
import { ListRowAction } from '@/ui/components/list/list-row-action';
import { formatOrderAmount, formatOrderDate, formatAcceptedAt } from '../orders-format';
import { DeliveryPlanStatusChip } from './delivery-plan-status-chip';

export function OrdersTable({
    data,
    isLoading,
    hasSearch,
    onPageChange,
    toolbar,
    error,
    sort,
    onSortChange,
}: {
    data: OrderList | undefined;
    isLoading: boolean;
    hasSearch: boolean;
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
            kind="orders"
            label={t('orders.table.label')}
            data={data}
            isLoading={isLoading}
            emptyTitle={t(hasSearch ? 'orders.table.noMatchesTitle' : 'orders.table.emptyTitle')}
            onPageChange={onPageChange}
            sort={sort}
            defaultSort={{ column: 'createdAt', direction: 'descending' }}
            onSortChange={onSortChange}
            columns={[
                {
                    id: 'reference',
                    label: t('orders.table.poNumber'),
                    className: 'po-list-reference-column',
                    sortKey: 'poNumber',
                },
                {
                    id: 'buyer',
                    label: t('orders.table.customer'),
                    className: 'po-list-buyer-column',
                    sortKey: 'buyerName',
                },
                {
                    id: 'items',
                    label: t('orders.table.items'),
                    className: 'po-list-items-column',
                    isItemCount: true,
                    sortKey: 'itemCount',
                },
                {
                    id: 'amount',
                    label: t('orders.table.orderTotal'),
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
                    id: 'delivery-plan',
                    label: t('deliveryPlanning.summary.title'),
                    className: 'po-list-delivery-plan-column',
                },
                {
                    id: 'date',
                    label: t('orders.table.createdDate'),
                    className: 'po-list-date-column',
                    sortKey: 'createdAt',
                },
                { id: 'action', label: t('orders.table.actions'), className: 'po-list-action-column' },
            ]}
            rows={(data?.items ?? []).map((order) => {
                const buyer = order.buyerName.trim() || order.poNumber;
                return {
                    id: order.id,
                    label: buyer,
                    itemCount: order.itemCount,
                    cells: [
                        <div key="identity" className="po-list-identity-copy">
                            <Link
                                className="po-list-po-number"
                                to={`/purchase-orders/${order.id}`}
                                title={order.poNumber}
                            >
                                {order.poNumber}
                            </Link>
                        </div>,
                        <BuyerIdentity key="buyer" name={buyer} subtitle="" to={`/purchase-orders/${order.id}`} />,
                        order.itemCount,
                        <div key="amount" className="po-list-money">
                            <strong className="po-list-amount">{formatOrderAmount(order.grandTotal)}</strong>
                        </div>,
                        <div key="delivery" className="po-list-date">
                            {order.requestedDeliveryDate ? formatOrderDate(order.requestedDeliveryDate) : '—'}
                        </div>,
                        <DeliveryPlanStatusChip key="delivery-plan" plan={order.deliveryPlan} />,
                        <div key="date" className="po-list-date">
                            <span>{order.createdAt ? formatAcceptedAt(order.createdAt).date : '—'}</span>
                        </div>,
                        <ListRowAction
                            key="action"
                            to={`/purchase-orders/${order.id}`}
                            label={t('orders.table.view')}
                        />,
                    ],
                };
            })}
        />
    );
}
