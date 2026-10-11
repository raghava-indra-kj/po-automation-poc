import { FileText, ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { OrderDetails } from '@/infra/api/po-automation/contracts/orders';
import { originalRequestDocumentUrl } from '@/infra/api/po-automation/documents';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { EntityAvatar } from '@/ui/components/entity-avatar';
import { StatusChip } from '@/ui/components/status-chip';
import { formatAcceptedAt } from '../orders-format';

/** Only actual accepted-order metadata is shown; no fictional source label or timeline. */
export function OrderDetailOverview({ order }: { order: OrderDetails }) {
    const { t } = useTranslation(commonNamespace);
    const buyerName = order.po.buyer.name?.trim() || order.po.poNumber || t('orders.detail.unknownBuyer');
    const accepted = formatAcceptedAt(order.acceptedAt);

    return (
        <section className="po-order-detail-overview" aria-label={t('orders.detail.overview')}>
            <div className="po-order-detail-identity">
                <EntityAvatar name={order.po.buyer.name} size="lg" />
                <div className="po-order-detail-identity-copy">
                    <h2>{buyerName}</h2>
                    <p>
                        {order.po.poNumber || t('orders.detail.missing')} · {t('orders.detail.confirmedOrder')}
                    </p>
                </div>
            </div>
            <div className="po-order-detail-overview-side">
                <StatusChip status="ACCEPTED" />
                <span>{t('orders.detail.acceptedOn', { date: accepted.date, time: accepted.time })}</span>
            </div>
            <div className="po-order-detail-overview-actions">
                <Link className="po-order-detail-secondary-action" to={`/requests/${order.sourceRequestReference}`}>
                    <FileText size={16} aria-hidden="true" />
                    {t('orders.detail.viewSourceRequest')}
                </Link>
                <a
                    className="po-order-detail-secondary-action"
                    href={originalRequestDocumentUrl(order.sourceRequestReference)}
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    <ExternalLink size={16} aria-hidden="true" />
                    {t('orders.detail.openOriginal')}
                </a>
            </div>
        </section>
    );
}
