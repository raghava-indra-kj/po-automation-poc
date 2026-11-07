import { type ReactNode, useState } from 'react';
import { Button } from '@heroui/react';
import {
    Building2,
    CalendarClock,
    ClipboardList,
    FileText,
    ListChecks,
    MapPin,
    ReceiptText,
    Users,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { OrderDetails } from '@/infra/api/po-automation/contracts/orders';
import type commonMessages from '../../../../../public/locales/en/common.json';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { ReviewSection } from '../../requests/review/review-section';
import { ReviewField } from '../../requests/review/review-field';
import { RequestItemsEditor } from '../../requests/review/request-items-editor';
import { ResolutionHistory } from '../../requests/review/resolution-history';
import { formatAcceptedAt } from '../orders-format';
import { ContactDetailsSection } from '@/ui/features/contact/contact-details-section';
import { OrderDeliveryPlan } from './order-delivery-plan';

type Field = {
    path: string;
    label:
        | `review.fields.${keyof typeof commonMessages.review.fields}`
        | 'orders.detail.createdAt'
        | `orders.detail.customer.${keyof typeof commonMessages.orders.detail.customer}`;
    value: string | null;
    kind?: 'date' | 'money' | 'multiline';
    wide?: boolean;
};
const ignoreChange = () => undefined;
const sectionIds = ['info', 'parties', 'addresses', 'items', 'deliveryPlan', 'terms'] as const;
type SectionId = (typeof sectionIds)[number] | 'contact' | 'resolutions' | 'customer';

function Fields({ fields, title, totals }: { fields: Field[]; title?: string; totals?: boolean }) {
    const { t } = useTranslation(commonNamespace);
    return (
        <div className="po-review-fields-container" role={title ? 'group' : undefined} aria-label={title}>
            {title && <h4>{title}</h4>}
            <div
                className={`po-review-field-grid${title ? ' po-review-group-field-grid' : ''}${totals ? ' po-review-totals-grid' : ''}`}
            >
                {fields.map(({ path, label, value, kind, wide }) => (
                    <ReviewField
                        key={path}
                        path={path}
                        label={t(label)}
                        value={value}
                        kind={kind}
                        isReadOnly
                        displayValue
                        onChange={ignoreChange}
                        className={[
                            wide && 'po-review-field-wide',
                            path === 'totals.grandTotal' && 'po-review-grand-total',
                        ]
                            .filter(Boolean)
                            .join(' ')}
                    />
                ))}
            </div>
        </div>
    );
}

/** Read-only confirmed fields, using the same flat disclosures and field layout as Request review. */
export function OrderDetailContent({
    order,
    fileRow,
    itemsOnly = false,
    id,
}: {
    order: OrderDetails;
    fileRow: ReactNode;
    itemsOnly?: boolean;
    id?: string;
}) {
    const { t } = useTranslation(commonNamespace);
    const [collapsed, setCollapsed] = useState<Set<SectionId>>(() => new Set());
    const { po } = order;
    const lineItems = (
        <RequestItemsEditor
            items={po.items}
            isReadOnly
            displayValue
            responsiveTiles={itemsOnly}
            productImages={order.productImages}
            onChange={ignoreChange}
            errors={{}}
        />
    );

    if (itemsOnly) {
        const title = t('deliveryPlanning.panel.items');
        return (
            <section className="po-review-editor-panel po-order-planning-items" id={id} aria-label={title}>
                <div className="po-review-pane-heading">
                    <div className="po-review-pane-heading-info">
                        <span className="po-review-pane-symbol">
                            <ReceiptText size={17} aria-hidden="true" />
                        </span>
                        <div className="po-review-pane-heading-copy">
                            <h2>{title}</h2>
                        </div>
                    </div>
                </div>
                <div key="items" className="po-review-editor-scroll">
                    {fileRow}
                    <div className="po-review-section-body">{lineItems}</div>
                </div>
            </section>
        );
    }

    const created = formatAcceptedAt(order.createdAt);
    const activeSectionIds: SectionId[] = [
        ...(order.contactSubmission ? (['contact'] as const) : []),
        ...sectionIds,
        ...(order.customer ? (['customer'] as const) : []),
        ...(order.resolutions.length > 0 ? (['resolutions'] as const) : []),
    ];
    const allCollapsed = activeSectionIds.every((id) => collapsed.has(id));
    function toggle(id: SectionId) {
        setCollapsed((previous) => {
            const next = new Set(previous);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }
    return (
        <section className="po-review-editor-panel" aria-label={t('review.editor.title')}>
            <div className="po-review-pane-heading po-review-editor-heading">
                <div className="po-review-pane-heading-info">
                    <span className="po-review-pane-symbol">
                        <ClipboardList size={17} aria-hidden="true" />
                    </span>
                    <div className="po-review-pane-heading-copy">
                        <h2>{t('review.editor.title')}</h2>
                    </div>
                </div>
                <div className="po-review-editor-heading-actions">
                    <Button
                        size="sm"
                        variant="ghost"
                        onPress={() => setCollapsed(allCollapsed ? new Set() : new Set(activeSectionIds))}
                    >
                        {t(allCollapsed ? 'review.sections.expandAll' : 'review.sections.collapseAll')}
                    </Button>
                </div>
            </div>
            <div className="po-review-editor-scroll">
                {fileRow}
                <ContactDetailsSection
                    details={order.contactSubmission}
                    collapsed={collapsed.has('contact')}
                    onToggle={() => toggle('contact')}
                />
                <ReviewSection
                    title={t('review.sections.po')}
                    icon={FileText}
                    collapsed={collapsed.has('info')}
                    onToggle={() => toggle('info')}
                >
                    <Fields
                        fields={[
                            { path: 'poNumber', label: 'review.fields.poNumber', value: po.poNumber },
                            { path: 'poDate', label: 'review.fields.poDate', value: po.poDate, kind: 'date' },
                            {
                                path: 'createdAt',
                                label: 'orders.detail.createdAt',
                                value: `${created.date} · ${created.time}`,
                            },
                        ]}
                    />
                </ReviewSection>
                <ReviewSection
                    title={t('review.sections.parties')}
                    icon={Building2}
                    collapsed={collapsed.has('parties')}
                    onToggle={() => toggle('parties')}
                >
                    <div className="po-review-grouped-fields">
                        <div className="po-review-field-groups">
                            <Fields
                                title={t('review.sections.buyer')}
                                fields={[
                                    { path: 'buyer.name', label: 'review.fields.customerName', value: po.buyer.name },
                                    { path: 'buyer.gstin', label: 'review.fields.gstin', value: po.buyer.gstin },
                                    {
                                        path: 'buyer.address',
                                        label: 'review.fields.customerAddress',
                                        value: po.buyer.address,
                                        kind: 'multiline',
                                        wide: true,
                                    },
                                ]}
                            />
                            <Fields
                                title={t('review.sections.supplier')}
                                fields={[
                                    {
                                        path: 'supplier.name',
                                        label: 'review.fields.supplierName',
                                        value: po.supplier.name,
                                    },
                                    { path: 'supplier.gstin', label: 'review.fields.gstin', value: po.supplier.gstin },
                                    {
                                        path: 'supplier.address',
                                        label: 'review.fields.supplierAddress',
                                        value: po.supplier.address,
                                        kind: 'multiline',
                                        wide: true,
                                    },
                                ]}
                            />
                        </div>
                    </div>
                </ReviewSection>
                <ReviewSection
                    title={t('review.sections.billingShipping')}
                    icon={MapPin}
                    collapsed={collapsed.has('addresses')}
                    onToggle={() => toggle('addresses')}
                >
                    <div className="po-review-grouped-fields">
                        <div className="po-review-field-groups">
                            <Fields
                                title={t('review.sections.billing')}
                                fields={[
                                    { path: 'billTo.name', label: 'review.fields.billToName', value: po.billTo.name },
                                    {
                                        path: 'billTo.address',
                                        label: 'review.fields.billToAddress',
                                        value: po.billTo.address,
                                        kind: 'multiline',
                                    },
                                ]}
                            />
                            <Fields
                                title={t('review.sections.shipping')}
                                fields={[
                                    { path: 'shipTo.name', label: 'review.fields.shipToName', value: po.shipTo.name },
                                    {
                                        path: 'shipTo.address',
                                        label: 'review.fields.shipToAddress',
                                        value: po.shipTo.address,
                                        kind: 'multiline',
                                    },
                                ]}
                            />
                        </div>
                    </div>
                </ReviewSection>
                <ReviewSection
                    title={t('review.sections.itemsTotals')}
                    icon={ReceiptText}
                    collapsed={collapsed.has('items')}
                    onToggle={() => toggle('items')}
                >
                    {lineItems}
                    <div className="po-review-totals">
                        <Fields
                            totals
                            fields={[
                                {
                                    path: 'totals.subtotal',
                                    label: 'review.fields.subtotal',
                                    value: po.totals.subtotal,
                                    kind: 'money',
                                },
                                {
                                    path: 'totals.discountAmount',
                                    label: 'review.fields.discountAmount',
                                    value: po.totals.discountAmount,
                                    kind: 'money',
                                },
                                { path: 'totals.taxRate', label: 'review.fields.taxRate', value: po.totals.taxRate },
                                {
                                    path: 'totals.taxAmount',
                                    label: 'review.fields.taxAmount',
                                    value: po.totals.taxAmount,
                                    kind: 'money',
                                },
                                {
                                    path: 'totals.grandTotal',
                                    label: 'review.fields.grandTotal',
                                    value: po.totals.grandTotal,
                                    kind: 'money',
                                },
                            ]}
                        />
                    </div>
                </ReviewSection>
                <ReviewSection
                    title={t('deliveryPlanning.summary.title')}
                    icon={CalendarClock}
                    collapsed={collapsed.has('deliveryPlan')}
                    onToggle={() => toggle('deliveryPlan')}
                >
                    <OrderDeliveryPlan orderId={order.id} summary={order.deliveryPlan} />
                </ReviewSection>
                {order.customer && (
                    <ReviewSection
                        title={t('orders.detail.customer.title')}
                        icon={Users}
                        collapsed={collapsed.has('customer')}
                        onToggle={() => toggle('customer')}
                    >
                        <Fields
                            fields={[
                                {
                                    path: 'customer.name',
                                    label: 'orders.detail.customer.name',
                                    value: order.customer.name,
                                },
                                {
                                    path: 'customer.gstin',
                                    label: 'orders.detail.customer.gstin',
                                    value: order.customer.gstin,
                                },
                                {
                                    path: 'customer.deliveryAddress',
                                    label: 'orders.detail.customer.deliveryAddress',
                                    value: order.shipToAddress
                                        ? [order.shipToAddress.name, order.shipToAddress.address]
                                              .filter(Boolean)
                                              .join('\n')
                                        : null,
                                    kind: 'multiline',
                                    wide: true,
                                },
                            ]}
                        />
                    </ReviewSection>
                )}
                {order.resolutions.length > 0 && (
                    <ReviewSection
                        title={t('review.resolutions.title')}
                        icon={ListChecks}
                        collapsed={collapsed.has('resolutions')}
                        onToggle={() => toggle('resolutions')}
                    >
                        <ResolutionHistory resolutions={order.resolutions} showLine />
                    </ReviewSection>
                )}
                <ReviewSection
                    title={t('review.sections.deliveryTerms')}
                    icon={CalendarClock}
                    collapsed={collapsed.has('terms')}
                    onToggle={() => toggle('terms')}
                >
                    <Fields
                        fields={[
                            {
                                path: 'requestedDeliveryDate',
                                label: 'review.fields.requestedDeliveryDate',
                                value: po.requestedDeliveryDate,
                                kind: 'date',
                                wide: true,
                            },
                            {
                                path: 'deliveryInstructions',
                                label: 'review.fields.deliveryInstructions',
                                value: po.deliveryInstructions,
                                kind: 'multiline',
                                wide: true,
                            },
                            {
                                path: 'paymentTerms',
                                label: 'review.fields.paymentTerms',
                                value: po.paymentTerms,
                                kind: 'multiline',
                                wide: true,
                            },
                            {
                                path: 'notes',
                                label: 'review.fields.notes',
                                value: po.notes,
                                kind: 'multiline',
                                wide: true,
                            },
                        ]}
                    />
                </ReviewSection>
            </div>
        </section>
    );
}
