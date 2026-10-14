import { lazy, Suspense, useRef, useState } from 'react';
import { Button, Chip, Spinner } from '@heroui/react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ExternalLink, Link2 } from 'lucide-react';
import { FaFilePdf } from 'react-icons/fa6';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import type { OrderDetails } from '@/infra/api/po-automation/contracts/orders';
import { originalRequestDocumentUrl } from '@/infra/api/po-automation/documents';
import { getRequest } from '@/infra/api/po-automation/requests';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { CustomerAvatar } from '@/ui/components/customer-avatar';
import { ErrorState } from '@/ui/components/error-state';
import { StatusChip } from '@/ui/components/status-chip';
import { poQueryKeys } from '@/ui/query/po-query-keys';
import { ResizableReviewWorkspace } from '../../requests/review/resizable-review-workspace';
import { OrderDetailContent } from '../components/order-detail-content';
import { OrderErpSyncButton } from '../components/order-erp-sync-button';
import { OrderExportButton } from '../components/order-export-button';
import { useOrderDetails } from '../order-detail-queries';
import '../../requests/review/request-review.css';
import '../order-detail.css';

const RequestDocumentViewer = lazy(() =>
    import('../../requests/review/request-document-viewer').then((module) => ({
        default: module.RequestDocumentViewer,
    })),
);

function OrderWorkspace({ order }: { order: OrderDetails }) {
    const { t } = useTranslation(commonNamespace);
    const [previewOpen, setPreviewOpen] = useState(false);
    const fileButton = useRef<HTMLButtonElement>(null);
    const source = useQuery({
        queryKey: poQueryKeys.requests.detail(order.sourceRequestReference),
        queryFn: () => getRequest(order.sourceRequestReference),
        refetchOnWindowFocus: false,
    });
    const request = source.data;
    function closePreview() {
        setPreviewOpen(false);
        requestAnimationFrame(() => fileButton.current?.focus({ preventScroll: true }));
    }
    return (
        <ResizableReviewWorkspace
            className="po-order-workspace"
            documentSide="end"
            maximizeDocumentOnOpen
            storageKey="po.order.pdfRatio"
            document={
                previewOpen && request ? (
                    <Suspense
                        fallback={
                            <div className="po-review-document-panel po-review-center-message" role="status">
                                <Spinner size="sm" />
                                {t('review.document.loading')}
                            </div>
                        }
                    >
                        <RequestDocumentViewer request={request} showFilename={false} onClose={closePreview} />
                    </Suspense>
                ) : null
            }
        >
            <OrderDetailContent
                order={order}
                fileRow={
                    <div className="po-order-file-row">
                        <FaFilePdf size={20} aria-hidden="true" />
                        {source.isPending ? (
                            <span role="status">{t('orders.detail.loadingDocument')}</span>
                        ) : source.isError ? (
                            <>
                                <span role="alert">{t('orders.detail.documentError')}</span>
                                <Button size="sm" variant="ghost" onPress={() => void source.refetch()}>
                                    {t('review.document.retry')}
                                </Button>
                            </>
                        ) : request ? (
                            <button
                                ref={fileButton}
                                type="button"
                                className="po-order-file-name"
                                title={request.document.originalFilename ?? undefined}
                                aria-expanded={previewOpen}
                                onClick={() => setPreviewOpen(true)}
                            >
                                {request.document.originalFilename || t('review.document.untitled')}
                            </button>
                        ) : null}
                        <a
                            href={originalRequestDocumentUrl(order.sourceRequestReference)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="po-review-pdf-open"
                            aria-label={t('review.document.openNewTab')}
                            title={t('review.document.openNewTab')}
                        >
                            <ExternalLink size={16} aria-hidden="true" />
                        </a>
                    </div>
                }
            />
        </ResizableReviewWorkspace>
    );
}

/** Confirmed data stays server-backed; only source metadata is read from the linked Request. */
export default function PurchaseOrderDetailPage() {
    const { t } = useTranslation(commonNamespace);
    const { orderId: rawOrderId } = useParams();
    const orderId = rawOrderId && /^\d+$/.test(rawOrderId) ? Number(rawOrderId) : NaN;
    const validOrderId = Number.isSafeInteger(orderId) && orderId > 0;
    const orderQuery = useOrderDetails(orderId, validOrderId);
    const order = orderQuery.data;
    return (
        <div className="po-review-screen po-order-screen">
            <header className="po-review-page-top">
                <div className="po-review-page-customer">
                    <Link
                        to="/purchase-orders"
                        className="po-review-return"
                        aria-label={t('navigation.backToPurchaseOrders')}
                        title={t('navigation.backToPurchaseOrders')}
                    >
                        <ArrowLeft size={20} aria-hidden="true" />
                    </Link>
                    {order && <CustomerAvatar name={order.po.buyer.name?.trim() || ''} />}
                    <div className="po-review-page-title">
                        <h1>
                            {order
                                ? order.po.buyer.name?.trim() || t('orders.detail.unknownBuyer')
                                : t('review.editor.title')}
                        </h1>
                        {order && (
                            <div className="po-review-page-badges">
                                {order.po.poNumber && (
                                    <Chip color="default" variant="soft" size="sm">
                                        {order.po.poNumber}
                                    </Chip>
                                )}
                                <StatusChip status="ACCEPTED" />
                            </div>
                        )}
                    </div>
                </div>
                {order && (
                    <div className="po-review-page-meta">
                        <OrderErpSyncButton key={`erp-${order.id}`} />
                        <OrderExportButton key={order.id} orderId={order.id} poNumber={order.po.poNumber || ''} />
                        <Link
                            className="po-review-confirmed-link"
                            to={`/requests/${order.sourceRequestReference}`}
                            aria-label={t('orders.detail.viewRequest')}
                            title={t('orders.detail.viewRequest')}
                        >
                            <span className="po-order-view-request-label">{t('orders.detail.viewRequest')}</span>
                            <Link2 size={15} aria-hidden="true" />
                        </Link>
                    </div>
                )}
            </header>
            {!validOrderId ? (
                <div className="po-review-center-message" role="alert">
                    {t('orders.detail.invalidId')}
                </div>
            ) : orderQuery.isPending ? (
                <div className="po-review-center-message" role="status">
                    <Spinner size="lg" />
                    {t('orders.detail.loading')}
                </div>
            ) : orderQuery.isError ? (
                <div className="po-review-center-message">
                    <ErrorState error={orderQuery.error} onRetry={() => void orderQuery.refetch()} />
                </div>
            ) : order ? (
                <OrderWorkspace key={order.id} order={order} />
            ) : null}
        </div>
    );
}
