import { Button, Spinner } from '@heroui/react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { getOrder } from '@/infra/api/po-automation/orders';
import { getRequest } from '@/infra/api/po-automation/requests';
import { poQueryKeys } from '@/ui/query/po-query-keys';
import { ProductImage } from '@/ui/features/products/components/product-image';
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
    const { po, productImages } = detail.data;
    if (!po.items.length) return <div className="po-line-items-feedback">{t('lists.noItems')}</div>;
    return (
        <section className="po-line-items" aria-label={t('lists.lineItems')}>
            <div className="po-line-items-table">
                <table aria-label={t('lists.lineItems')}>
                    <thead>
                        <tr>
                            <th scope="col" className="po-line-number-column">
                                #
                            </th>
                            <th scope="col" className="po-line-description-column">
                                {t('lists.product')}
                            </th>
                            <th scope="col">{t('lists.quantity')}</th>
                            <th scope="col">{t('lists.unitPrice')}</th>
                            <th scope="col">{t('lists.lineTotal')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {po.items.map((item, index) => (
                            <tr key={`${item.lineNumber}-${index}`}>
                                <td className="po-line-number-column">{item.lineNumber}</td>
                                <td className="po-line-description-column">
                                    <span className="po-line-product">
                                        <ProductImage size="sm" url={productImages[item.lineNumber]} />
                                        <strong>{item.description || '—'}</strong>
                                    </span>
                                </td>
                                <td>
                                    {formatOrderQuantity(item.quantity)}{' '}
                                    <span className="po-list-muted">{item.uom}</span>
                                </td>
                                <td>{formatOrderUnitPrice(item.unitPrice)}</td>
                                <td>{formatOrderAmount(item.lineAmount)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    );
}
