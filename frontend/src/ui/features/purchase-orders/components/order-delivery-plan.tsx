import { Spinner } from '@heroui/react';
import { useTranslation } from 'react-i18next';
import type { OrderDeliveryPlanSummary } from '@/infra/api/po-automation/contracts/orders';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { ErrorState } from '@/ui/components/error-state';
import { useDeliveryPlanning } from '@/ui/features/delivery-planning/delivery-plan-queries';
import { ProductImage } from '../../products/components/product-image';
import { formatRequestQuantity } from '../../requests/requests-format';
import { formatOrderDate } from '../orders-format';

export function OrderDeliveryPlan({ orderId, summary }: { orderId: number; summary: OrderDeliveryPlanSummary | null }) {
    const { t } = useTranslation(commonNamespace);
    const planning = useDeliveryPlanning(orderId, Boolean(summary));
    const plan = planning.data?.plan;
    const lines = new Map(planning.data?.lines.map((line) => [line.id, line]));

    if (planning.data ? !plan : !summary) {
        return <p className="po-order-plan-note">{t('deliveryPlanning.summary.noPlan')}</p>;
    }

    return (
        <div className="po-order-plan">
            {summary && planning.isPending && (
                <div className="po-order-plan-loading" role="status">
                    <Spinner size="sm" />
                    {t('deliveryPlanning.loading')}
                </div>
            )}
            {summary && planning.isError && (
                <ErrorState error={planning.error} onRetry={() => void planning.refetch()} />
            )}
            {plan && (
                <>
                    {plan.deliveries.length === 0 ? (
                        <p className="po-order-plan-note">{t('deliveryPlanning.summary.noDeliveries')}</p>
                    ) : (
                        <ol className="po-order-plan-deliveries" aria-label={t('deliveryPlanning.summary.title')}>
                            {plan.deliveries.map((delivery) => (
                                <li className="po-order-plan-delivery" key={delivery.id}>
                                    <div className="po-order-plan-delivery-heading">
                                        <h4>
                                            {t('deliveryPlanning.summary.delivery', { sequence: delivery.sequenceNo })}
                                        </h4>
                                        <dl className="po-order-plan-arrival">
                                            <dt>{t('deliveryPlanning.summary.arrival')}</dt>
                                            <dd>
                                                {delivery.plannedDeliveryDate ? (
                                                    <time dateTime={delivery.plannedDeliveryDate}>
                                                        {formatOrderDate(delivery.plannedDeliveryDate)}
                                                    </time>
                                                ) : (
                                                    t('deliveryPlanning.summary.noArrivals')
                                                )}
                                            </dd>
                                        </dl>
                                    </div>
                                    {delivery.items.length === 0 ? (
                                        <p className="po-order-plan-note">{t('deliveryPlanning.summary.noItems')}</p>
                                    ) : (
                                        <ul
                                            className="po-order-plan-items"
                                            aria-label={t('deliveryPlanning.summary.items')}
                                        >
                                            {delivery.items.map((item) => {
                                                const line = lines.get(item.purchaseOrderItemId);
                                                return (
                                                    <li key={item.id}>
                                                        <span className="po-product-inline">
                                                            <ProductImage size="sm" url={line?.productImageUrl} />
                                                            {line?.description ?? item.purchaseOrderItemId}
                                                        </span>
                                                        <strong>
                                                            {formatRequestQuantity(
                                                                item.quantity,
                                                                line?.planningUom ?? line?.uom ?? null,
                                                            )}
                                                        </strong>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    )}
                                </li>
                            ))}
                        </ol>
                    )}
                    {plan.splitReason && (
                        <dl className="po-order-plan-reason">
                            <dt>{t('deliveryPlanning.summary.splitReason')}</dt>
                            <dd>{plan.splitReason}</dd>
                        </dl>
                    )}
                </>
            )}
        </div>
    );
}
