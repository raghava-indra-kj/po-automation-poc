import { Spinner } from '@heroui/react';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { ErrorState } from '@/ui/components/error-state';
import { PageContainer } from '@/ui/layout/page-container';
import { PageHeader } from '@/ui/layout/page-header';
import { OrderDetailOverview } from '../components/order-detail-overview';
import {
    OrderAcceptanceCard,
    OrderAddressesCard,
    OrderDeliveryCard,
    OrderInformationCard,
    OrderItemsCard,
    OrderPartiesCard,
    OrderTotalsCard,
} from '../components/order-detail-sections';
import { useOrderDetails } from '../order-detail-queries';
import '../order-detail.css';

/** Server-backed, read-only accepted PO snapshot. Review/acceptance logic lives in Requests. */
export default function PurchaseOrderDetailPage() {
    const { t } = useTranslation(commonNamespace);
    const { orderId: rawOrderId } = useParams();
    const orderId = rawOrderId && /^\d+$/.test(rawOrderId) ? Number(rawOrderId) : NaN;
    const validOrderId = Number.isSafeInteger(orderId) && orderId > 0;
    const orderQuery = useOrderDetails(orderId, validOrderId);
    const order = orderQuery.data;

    return (
        <PageContainer>
            <Link className="po-back-link" to="/purchase-orders">
                <ArrowLeft size={17} aria-hidden="true" />
                {t('navigation.backToPurchaseOrders')}
            </Link>
            <PageHeader
                title={t('pages.purchaseOrderDetail.title')}
                description={t('pages.purchaseOrderDetail.description')}
            />
            {!validOrderId ? (
                <div className="po-order-detail-feedback" role="alert">
                    {t('orders.detail.invalidId')}
                </div>
            ) : orderQuery.isPending ? (
                <div className="po-order-detail-feedback" role="status">
                    <Spinner size="lg" />
                    {t('orders.detail.loading')}
                </div>
            ) : orderQuery.isError ? (
                <div className="po-order-detail-feedback">
                    <ErrorState error={orderQuery.error} onRetry={() => void orderQuery.refetch()} />
                </div>
            ) : order ? (
                <div className="po-order-detail-page">
                    <OrderDetailOverview order={order} />
                    <div className="po-order-detail-layout">
                        <div className="po-order-detail-main-column">
                            <OrderInformationCard order={order} />
                            <OrderPartiesCard order={order} />
                            <OrderAddressesCard order={order} />
                            <OrderItemsCard order={order} />
                            <OrderDeliveryCard order={order} />
                        </div>
                        <aside className="po-order-detail-side-column" aria-label={t('orders.detail.summaryAside')}>
                            <OrderTotalsCard order={order} />
                            <OrderAcceptanceCard order={order} />
                        </aside>
                    </div>
                </div>
            ) : null}
        </PageContainer>
    );
}
