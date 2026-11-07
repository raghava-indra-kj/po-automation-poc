import { Spinner, Table } from '@heroui/react';
import { CalendarDays } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { OrderDeliveryPlanSummary } from '@/infra/api/po-automation/contracts/orders';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { ErrorState } from '@/ui/components/error-state';
import { useDeliveryPlanning } from '@/ui/features/delivery-planning/delivery-plan-queries';
import { ProductImage } from '../../products/components/product-image';
import { formatRequestQuantity } from '../../requests/requests-format';
import { formatOrderDate } from '../orders-format';

/** The plan reads like the items table above it: one header, a band for each delivery, and a row for each product. */
export function OrderDeliveryPlan({ orderId, summary }: { orderId: number; summary: OrderDeliveryPlanSummary | null }) {
    const { t } = useTranslation(commonNamespace);
    const planning = useDeliveryPlanning(orderId, Boolean(summary));
    const plan = planning.data?.plan;
    const lines = new Map(planning.data?.lines.map((line) => [line.id, line]));

    if (planning.data ? !plan : !summary) {
        return <p className="po-order-plan-note">{t('deliveryPlanning.summary.noPlan')}</p>;
    }

    const rows = (plan?.deliveries ?? []).flatMap((delivery) => [
        { id: `d-${delivery.id}`, kind: 'delivery' as const, delivery },
        ...(delivery.items.length === 0
            ? [{ id: `e-${delivery.id}`, kind: 'empty' as const, delivery }]
            : delivery.items.map((item) => ({ id: `i-${item.id}`, kind: 'item' as const, delivery, item }))),
    ]);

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
                        <Table className="po-review-items-table po-order-plan-table">
                            <Table.ScrollContainer className="po-review-items-table-scroll">
                                <Table.Content aria-label={t('deliveryPlanning.summary.title')}>
                                    <Table.Header>
                                        <Table.Column id="product" isRowHeader>
                                            {t('review.items.product')}
                                        </Table.Column>
                                        <Table.Column id="quantity">{t('review.items.quantity')}</Table.Column>
                                    </Table.Header>
                                    <Table.Body items={rows}>
                                        {(row) => {
                                            if (row.kind === 'delivery') {
                                                const { delivery } = row;
                                                return (
                                                    <Table.Row
                                                        id={row.id}
                                                        textValue={t('deliveryPlanning.summary.delivery', {
                                                            sequence: delivery.sequenceNo,
                                                        })}
                                                        className="po-order-plan-group-row"
                                                    >
                                                        <Table.Cell colSpan={2}>
                                                            <div className="po-order-plan-delivery-heading">
                                                                <span
                                                                    className="po-order-plan-badge"
                                                                    aria-hidden="true"
                                                                >
                                                                    {delivery.sequenceNo}
                                                                </span>
                                                                <h4>
                                                                    {t('deliveryPlanning.summary.delivery', {
                                                                        sequence: delivery.sequenceNo,
                                                                    })}
                                                                </h4>
                                                                <dl className="po-order-plan-arrival">
                                                                    <dt className="sr-only">
                                                                        {t('deliveryPlanning.summary.arrival')}
                                                                    </dt>
                                                                    <dd>
                                                                        {delivery.plannedDeliveryDate ? (
                                                                            <time
                                                                                dateTime={delivery.plannedDeliveryDate}
                                                                            >
                                                                                <CalendarDays
                                                                                    size={13}
                                                                                    aria-hidden="true"
                                                                                />
                                                                                {formatOrderDate(
                                                                                    delivery.plannedDeliveryDate,
                                                                                )}
                                                                            </time>
                                                                        ) : (
                                                                            t('deliveryPlanning.summary.noArrivals')
                                                                        )}
                                                                    </dd>
                                                                </dl>
                                                            </div>
                                                        </Table.Cell>
                                                    </Table.Row>
                                                );
                                            }
                                            if (row.kind === 'empty') {
                                                return (
                                                    <Table.Row
                                                        id={row.id}
                                                        textValue={t('deliveryPlanning.summary.noItems')}
                                                    >
                                                        <Table.Cell colSpan={2}>
                                                            <span className="po-order-plan-note">
                                                                {t('deliveryPlanning.summary.noItems')}
                                                            </span>
                                                        </Table.Cell>
                                                    </Table.Row>
                                                );
                                            }
                                            const line = lines.get(row.item.purchaseOrderItemId);
                                            const name = line?.description ?? String(row.item.purchaseOrderItemId);
                                            return (
                                                <Table.Row id={row.id} textValue={name}>
                                                    <Table.Cell>
                                                        <span className="po-product-inline">
                                                            <ProductImage size="sm" url={line?.productImageUrl} />
                                                            <span className="po-order-plan-product">
                                                                <strong>{name}</strong>
                                                                {line?.productCode && <small>{line.productCode}</small>}
                                                            </span>
                                                        </span>
                                                    </Table.Cell>
                                                    <Table.Cell className="po-review-item-quantity">
                                                        {formatRequestQuantity(
                                                            row.item.quantity,
                                                            line?.planningUom ?? line?.uom ?? null,
                                                        )}
                                                    </Table.Cell>
                                                </Table.Row>
                                            );
                                        }}
                                    </Table.Body>
                                </Table.Content>
                            </Table.ScrollContainer>
                        </Table>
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
