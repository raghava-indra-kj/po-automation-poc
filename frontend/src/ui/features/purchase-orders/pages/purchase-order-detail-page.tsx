import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import { Button, Chip, Spinner } from '@heroui/react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CalendarClock, ExternalLink, Link2 } from 'lucide-react';
import { DocumentFileIcon } from '@/ui/components/document-file-icon';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router';
import type { OrderDetails } from '@/infra/api/po-automation/contracts/orders';
import { originalRequestDocumentUrl } from '@/infra/api/po-automation/documents';
import { getRequest } from '@/infra/api/po-automation/requests';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { CustomerAvatar } from '@/ui/components/customer-avatar';
import { ErrorState } from '@/ui/components/error-state';
import { StatusChip } from '@/ui/components/status-chip';
import { DeliveryPlanningPanel } from '@/ui/features/delivery-planning/components/delivery-planning-panel';
import { poQueryKeys } from '@/ui/query/po-query-keys';
import { ResizableReviewWorkspace } from '../../requests/review/resizable-review-workspace';
import { DeliveryPlanStatusChip } from '../components/delivery-plan-status-chip';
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

type SidePanel = 'delivery-plan' | 'source-pdf';

function OrderWorkspace({
    order,
    panel,
    plannerId,
    onShowPdf,
    onClosePanel,
}: {
    order: OrderDetails;
    panel: SidePanel | null;
    plannerId: string;
    onShowPdf: () => void;
    onClosePanel: () => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const [planningView, setPlanningView] = useState<'items' | 'plan'>('plan');
    const planningOpen = panel === 'delivery-plan';
    const previewOpen = panel === 'source-pdf';
    const itemsId = useId();
    const fileButton = useRef<HTMLButtonElement>(null);
    const wasPreviewOpen = useRef(previewOpen);
    const source = useQuery({
        queryKey: poQueryKeys.requests.detail(order.sourceRequestReference),
        queryFn: () => getRequest(order.sourceRequestReference),
        refetchOnWindowFocus: false,
    });
    const request = source.data;
    useEffect(() => {
        if (!planningOpen) setPlanningView('plan');
        if (wasPreviewOpen.current && panel === null) fileButton.current?.focus({ preventScroll: true });
        wasPreviewOpen.current = previewOpen;
    }, [panel, planningOpen, previewOpen]);

    return (
        <ResizableReviewWorkspace
            className={
                planningOpen
                    ? `po-order-workspace po-order-workspace--planning po-order-workspace--${planningView}`
                    : 'po-order-workspace'
            }
            documentSide="end"
            maximizeDocumentOnOpen={previewOpen}
            defaultRatio={planningOpen ? 0.5 : undefined}
            storageKey={planningOpen ? 'po.order.deliveryPlanRatio' : 'po.order.pdfRatio'}
            secondaryPanelLabel={planningOpen ? t('deliveryPlanning.title') : undefined}
            toolbar={
                planningOpen && (
                    <div
                        className="po-order-planning-views"
                        role="group"
                        aria-label={t('deliveryPlanning.panel.views')}
                    >
                        <Button
                            size="sm"
                            variant={planningView === 'items' ? 'secondary' : 'ghost'}
                            aria-controls={itemsId}
                            aria-pressed={planningView === 'items'}
                            onPress={() => setPlanningView('items')}
                        >
                            {t('deliveryPlanning.panel.items')}
                        </Button>
                        <Button
                            size="sm"
                            variant={planningView === 'plan' ? 'secondary' : 'ghost'}
                            aria-controls={plannerId}
                            aria-pressed={planningView === 'plan'}
                            onPress={() => setPlanningView('plan')}
                        >
                            {t('deliveryPlanning.panel.plan')}
                        </Button>
                    </div>
                )
            }
            document={
                planningOpen ? (
                    <DeliveryPlanningPanel
                        orderId={order.id}
                        id={plannerId}
                        onClose={onClosePanel}
                        instructions={order.po.deliveryInstructions}
                    />
                ) : previewOpen && request ? (
                    <Suspense
                        fallback={
                            <div className="po-review-document-panel po-review-center-message" role="status">
                                <Spinner size="sm" />
                                {t('review.document.loading')}
                            </div>
                        }
                    >
                        <RequestDocumentViewer request={request} showFilename={false} onClose={onClosePanel} />
                    </Suspense>
                ) : null
            }
        >
            <OrderDetailContent
                order={order}
                itemsOnly={planningOpen}
                id={planningOpen ? itemsId : undefined}
                fileRow={
                    <div className="po-order-file-row">
                        <DocumentFileIcon filename={request?.document.originalFilename ?? undefined} size={20} />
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
                                onClick={onShowPdf}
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
    const [searchParams, setSearchParams] = useSearchParams();
    const requestedPanel = searchParams.get('panel');
    const panel = requestedPanel === 'delivery-plan' || requestedPanel === 'source-pdf' ? requestedPanel : null;
    const planningOpen = panel === 'delivery-plan';
    const plannerId = useId();
    const planButton = useRef<HTMLButtonElement>(null);
    const previousPanel = useRef(panel);
    useEffect(() => {
        if (previousPanel.current === 'delivery-plan' && panel === null) {
            planButton.current?.focus({ preventScroll: true });
        }
        previousPanel.current = panel;
    }, [panel]);
    const plan = order?.deliveryPlan ?? null;
    const planAction = t(
        !plan
            ? 'deliveryPlanning.actions.plan'
            : plan.status === 'DRAFT'
              ? 'deliveryPlanning.actions.continue'
              : 'deliveryPlanning.actions.view',
    );

    function selectPanel(next: SidePanel | null) {
        if (panel === next) return;
        const search = new URLSearchParams(searchParams);
        if (next) search.set('panel', next);
        else search.delete('panel');
        setSearchParams(search, { replace: true, preventScrollReset: true });
    }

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
                                    <Chip
                                        color="default"
                                        variant="soft"
                                        size="sm"
                                        className="po-order-number-chip"
                                        title={order.po.poNumber}
                                    >
                                        {order.po.poNumber}
                                    </Chip>
                                )}
                                <StatusChip status="ACCEPTED" />
                                <DeliveryPlanStatusChip plan={plan} withContext />
                            </div>
                        )}
                    </div>
                </div>
                {order && (
                    <div className="po-review-page-meta">
                        <Button
                            ref={planButton}
                            size="sm"
                            variant="secondary"
                            aria-label={planAction}
                            aria-expanded={planningOpen}
                            aria-controls={planningOpen ? plannerId : undefined}
                            onPress={() => selectPanel(planningOpen ? null : 'delivery-plan')}
                        >
                            <CalendarClock size={16} aria-hidden="true" />
                            <span className="po-order-plan-action-label">{planAction}</span>
                        </Button>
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
            ) : order ? (
                <OrderWorkspace
                    key={order.id}
                    order={order}
                    panel={panel}
                    plannerId={plannerId}
                    onShowPdf={() => selectPanel('source-pdf')}
                    onClosePanel={() => selectPanel(null)}
                />
            ) : orderQuery.isError ? (
                <div className="po-review-center-message">
                    <ErrorState error={orderQuery.error} onRetry={() => void orderQuery.refetch()} />
                </div>
            ) : null}
        </div>
    );
}
