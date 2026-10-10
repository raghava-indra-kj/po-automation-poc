import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { OrderList } from '@/infra/api/po-automation/contracts/orders';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { ExpandableListTable, type ListTableToolbar } from '@/ui/components/list/expandable-list-table';
import { BuyerIdentity } from '@/ui/components/list/buyer-identity';
import { ListRowAction } from '@/ui/components/list/list-row-action';
import { formatAcceptedAt, formatOrderAmount, formatOrderDate } from '../orders-format';

export function OrdersTable({
    data,
    isLoading,
    hasSearch,
    onPageChange,
    onPageSizeChange,
    toolbar,
    error,
}: {
    data: OrderList | undefined;
    isLoading: boolean;
    hasSearch: boolean;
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
            kind="orders"
            label={t('orders.table.label')}
            data={data}
            isLoading={isLoading}
            emptyTitle={t(hasSearch ? 'orders.table.noMatchesTitle' : 'orders.table.emptyTitle')}
            emptyDescription={t(hasSearch ? 'orders.table.noMatchesDescription' : 'orders.table.emptyDescription')}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
            columns={[
                { id: 'reference', label: t('lists.poReference'), className: 'po-list-reference-column' },
                { id: 'buyer', label: t('lists.buyer'), className: 'po-list-buyer-column' },
                { id: 'supplier', label: t('orders.table.supplier'), className: 'po-list-supplier-column' },
                { id: 'date', label: t('orders.table.poDate') },
                { id: 'accepted', label: t('orders.table.acceptedAt'), defaultHidden: true },
                { id: 'amount', label: t('orders.table.amount'), className: 'po-list-numeric' },
                { id: 'action', label: t('orders.table.action'), className: 'po-list-action-column' },
            ]}
            rows={(data?.items ?? []).map((order) => {
                const date = formatAcceptedAt(order.acceptedAt);
                const buyer = order.buyerName.trim() || order.poNumber;
                return {
                    id: order.id,
                    label: buyer,
                    itemCount: order.itemCount,
                    cells: [
                        <div key="identity" className="po-list-identity-copy">
                            <Link className="po-list-po-number" to={`/purchase-orders/${order.id}`}>
                                {order.poNumber}
                            </Link>
                        </div>,
                        <BuyerIdentity key="buyer" name={buyer} subtitle="" to={`/purchase-orders/${order.id}`} />,
                        <span key="supplier" className="po-list-supplier" title={order.supplierName}>
                            {order.supplierName}
                        </span>,
                        <span key="date" className="po-list-date">
                            {formatOrderDate(order.poDate)}
                        </span>,
                        <div key="received" className="po-list-date">
                            <span>{date.date}</span>
                            <small>{date.time}</small>
                        </div>,
                        <strong key="amount" className="po-list-amount">
                            {formatOrderAmount(order.grandTotal, order.currency)}
                        </strong>,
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
