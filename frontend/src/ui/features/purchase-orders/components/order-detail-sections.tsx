import { Building2, CalendarClock, ClipboardCheck, FileText, MapPin, Package, ReceiptText, Truck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { OrderDetails } from '@/infra/api/po-automation/contracts/orders';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { DetailField } from '@/ui/components/detail-field';
import { SectionCard } from '@/ui/components/section-card';
import { formatOrderTaxRate } from '../order-detail-format';
import { formatAcceptedAt, formatOrderAmount, formatOrderDate } from '../orders-format';
import { OrderItemsTable } from './order-items-table';

/** Show the fixed accepted-PO header fields without creating fake defaults. */
export function OrderInformationCard({ order }: { order: OrderDetails }) {
    const { t } = useTranslation(commonNamespace);
    const { po } = order;
    return (
        <SectionCard>
            <SectionCard.Header title={t('orders.detail.sections.info')} icon={FileText} tone="accent" />
            <SectionCard.Body>
                <div className="po-order-detail-field-grid">
                    <DetailField label={t('review.fields.poNumber')} value={po.poNumber} />
                    <DetailField
                        label={t('review.fields.poDate')}
                        value={po.poDate ? formatOrderDate(po.poDate) : null}
                    />
                    <DetailField label={t('review.fields.currency')} value={po.currency} />
                    <DetailField
                        label={t('review.fields.requestedDeliveryDate')}
                        value={po.requestedDeliveryDate ? formatOrderDate(po.requestedDeliveryDate) : null}
                    />
                </div>
            </SectionCard.Body>
        </SectionCard>
    );
}

export function OrderPartiesCard({ order }: { order: OrderDetails }) {
    const { t } = useTranslation(commonNamespace);
    const { buyer, supplier } = order.po;
    return (
        <SectionCard>
            <SectionCard.Header title={t('orders.detail.sections.parties')} icon={Building2} tone="neutral" />
            <SectionCard.Body>
                <div className="po-order-detail-paired-grid">
                    <div className="po-order-detail-subsection">
                        <h3>{t('review.sections.buyer')}</h3>
                        <DetailField label={t('review.fields.name')} value={buyer.name} />
                        <DetailField label={t('review.fields.gstin')} value={buyer.gstin} />
                        <DetailField label={t('review.fields.address')} value={buyer.address} />
                    </div>
                    <div className="po-order-detail-subsection">
                        <h3>{t('review.sections.supplier')}</h3>
                        <DetailField label={t('review.fields.name')} value={supplier.name} />
                        <DetailField label={t('review.fields.gstin')} value={supplier.gstin} />
                        <DetailField label={t('review.fields.address')} value={supplier.address} />
                    </div>
                </div>
            </SectionCard.Body>
        </SectionCard>
    );
}

export function OrderAddressesCard({ order }: { order: OrderDetails }) {
    const { t } = useTranslation(commonNamespace);
    const { billTo, shipTo } = order.po;
    return (
        <SectionCard>
            <SectionCard.Header title={t('orders.detail.sections.addresses')} icon={MapPin} tone="neutral" />
            <SectionCard.Body>
                <div className="po-order-detail-paired-grid">
                    <div className="po-order-detail-subsection">
                        <h3>
                            <Building2 size={15} aria-hidden="true" />
                            {t('orders.detail.billTo')}
                        </h3>
                        <DetailField label={t('review.fields.billToName')} value={billTo.name} />
                        <DetailField label={t('review.fields.billToAddress')} value={billTo.address} />
                    </div>
                    <div className="po-order-detail-subsection">
                        <h3>
                            <Truck size={15} aria-hidden="true" />
                            {t('orders.detail.shipTo')}
                        </h3>
                        <DetailField label={t('review.fields.shipToName')} value={shipTo.name} />
                        <DetailField label={t('review.fields.shipToAddress')} value={shipTo.address} />
                    </div>
                </div>
            </SectionCard.Body>
        </SectionCard>
    );
}

export function OrderItemsCard({ order }: { order: OrderDetails }) {
    const { t } = useTranslation(commonNamespace);
    const { items, currency } = order.po;
    return (
        <SectionCard className="po-order-detail-items-section">
            <SectionCard.Header
                title={t('orders.detail.sections.items')}
                icon={Package}
                tone="accent"
                actions={
                    <span className="po-order-detail-items-count">
                        {t('orders.detail.items.count', { count: items.length })}
                    </span>
                }
            />
            <SectionCard.Body>
                <OrderItemsTable items={items} currency={currency} />
            </SectionCard.Body>
        </SectionCard>
    );
}

export function OrderDeliveryCard({ order }: { order: OrderDetails }) {
    const { t } = useTranslation(commonNamespace);
    const { po } = order;
    return (
        <SectionCard>
            <SectionCard.Header title={t('orders.detail.sections.terms')} icon={CalendarClock} tone="neutral" />
            <SectionCard.Body>
                <div className="po-order-detail-field-grid po-order-detail-terms-grid">
                    <DetailField label={t('review.fields.paymentTerms')} value={po.paymentTerms} />
                    <DetailField label={t('review.fields.deliveryInstructions')} value={po.deliveryInstructions} />
                    <DetailField label={t('review.fields.notes')} value={po.notes} className="po-order-detail-notes" />
                </div>
            </SectionCard.Body>
        </SectionCard>
    );
}

export function OrderTotalsCard({ order }: { order: OrderDetails }) {
    const { t } = useTranslation(commonNamespace);
    const { currency, totals } = order.po;
    return (
        <SectionCard>
            <SectionCard.Header title={t('orders.detail.sections.totals')} icon={ReceiptText} tone="success" />
            <SectionCard.Body className="po-order-detail-totals-body">
                <div className="po-order-detail-total-row">
                    <span>{t('review.fields.subtotal')}</span>
                    <span>{formatOrderAmount(totals.subtotal, currency)}</span>
                </div>
                <div className="po-order-detail-total-row">
                    <span>{t('review.fields.discountAmount')}</span>
                    <span>{formatOrderAmount(totals.discountAmount, currency)}</span>
                </div>
                <div className="po-order-detail-total-row">
                    <span>{t('review.fields.taxRate')}</span>
                    <span>{formatOrderTaxRate(totals.taxRate)}</span>
                </div>
                <div className="po-order-detail-total-row">
                    <span>{t('review.fields.taxAmount')}</span>
                    <span>{formatOrderAmount(totals.taxAmount, currency)}</span>
                </div>
                <div className="po-order-detail-total-final">
                    <span>{t('review.fields.grandTotal')}</span>
                    <strong>{formatOrderAmount(totals.grandTotal, currency)}</strong>
                </div>
            </SectionCard.Body>
        </SectionCard>
    );
}

/** Honest acceptance trace only: the API has no complete event timeline. */
export function OrderAcceptanceCard({ order }: { order: OrderDetails }) {
    const { t } = useTranslation(commonNamespace);
    const accepted = formatAcceptedAt(order.acceptedAt);
    return (
        <SectionCard>
            <SectionCard.Header title={t('orders.detail.sections.acceptance')} icon={ClipboardCheck} tone="accent" />
            <SectionCard.Body>
                <div className="po-order-detail-acceptance-fields">
                    <DetailField label={t('orders.detail.acceptedAt')} value={`${accepted.date} · ${accepted.time}`} />
                    <DetailField
                        label={t('orders.detail.sourceRequest')}
                        value={
                            <Link className="po-order-detail-inline-link" to={`/requests/${order.sourceRequestId}`}>
                                {t('review.requestNumber', { number: order.sourceRequestId })}
                            </Link>
                        }
                    />
                </div>
            </SectionCard.Body>
        </SectionCard>
    );
}
