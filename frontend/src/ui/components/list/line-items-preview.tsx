import { Button, Spinner } from '@heroui/react';
import { useQuery } from '@tanstack/react-query';
import { PackageOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { getOrder } from '@/infra/api/po-automation/orders';
import { getRequest } from '@/infra/api/po-automation/requests';
import { poQueryKeys } from '@/ui/query/po-query-keys';
import { formatOrderAmount } from '@/ui/features/purchase-orders/orders-format';
import { formatOrderQuantity, formatOrderUnitPrice } from '@/ui/features/purchase-orders/order-detail-format';

/** Details are fetched only while expanded and reuse the existing detail cache. */
export function LineItemsPreview({ id, kind }: { id: number; kind: 'orders' | 'requests' }) {
    const { t } = useTranslation(commonNamespace);
    const detail = useQuery({
        queryKey: kind === 'orders' ? poQueryKeys.orders.detail(id) : poQueryKeys.requests.detail(id),
        queryFn: async () => (kind === 'orders' ? await getOrder(id) : await getRequest(id)),
    });
    if (detail.isPending)
        return (
            <div className="po-line-items-feedback" role="status">
                <Spinner size="sm" />
                {t('lists.loadingItems')}
            </div>
        );
    if (detail.isError)
        return (
            <div className="po-line-items-feedback" role="alert">
                {t('lists.itemsError')}
                <Button size="sm" variant="secondary" onPress={() => void detail.refetch()}>
                    {t('feedback.retry')}
                </Button>
            </div>
        );
    const { po } = detail.data;
    if (!po.items.length)
        return (
            <div className="po-line-items-feedback">
                <PackageOpen size={18} />
                {t('lists.noItems')}
            </div>
        );
    return (
        <section className="po-line-items" aria-label={t('lists.lineItems')}>
            <div className="po-line-items-heading">
                <PackageOpen size={16} aria-hidden="true" />
                <strong>{t('lists.lineItems')}</strong>
                <span>{po.items.length}</span>
            </div>
            <table aria-label={t('lists.lineItems')}>
                <thead>
                    <tr>
                        <th>{t('lists.product')}</th>
                        <th>{t('lists.quantity')}</th>
                        <th>{t('lists.unitPrice')}</th>
                        <th>{t('lists.lineTotal')}</th>
                    </tr>
                </thead>
                <tbody>
                    {po.items.map((item, index) => (
                        <tr key={`${item.lineNumber}-${index}`}>
                            <td>
                                <span className="po-line-number">{item.lineNumber}</span>
                                <span className="po-line-product">
                                    <strong>{item.description || '—'}</strong>
                                    <small>{item.productCode || '—'}</small>
                                </span>
                            </td>
                            <td>
                                {formatOrderQuantity(item.quantity)} <span className="po-list-muted">{item.uom}</span>
                            </td>
                            <td>{formatOrderUnitPrice(item.unitPrice, po.currency)}</td>
                            <td>{formatOrderAmount(item.lineAmount, po.currency)}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </section>
    );
}
