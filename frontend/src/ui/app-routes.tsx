import { Navigate, useLocation, useParams, useRoutes, type RouteObject } from 'react-router';
import NotFoundPage from './features/errors/pages/not-found-page';
import ProcessingIssuesPage from './features/processing/pages/processing-issues-page';
import ProductsPage from './features/products/pages/products-page';
import CustomersPage from './features/customers/pages/customers-page';
import PurchaseOrderDetailPage from './features/purchase-orders/pages/purchase-order-detail-page';
import PurchaseOrdersPage from './features/purchase-orders/pages/purchase-orders-page';
import RequestReviewPage from './features/requests/pages/request-review-page';
import RequestsPage from './features/requests/pages/requests-page';
import { AppShell } from './layout/app-shell';
import { ReviewShell } from './layout/review-shell';
import OrderRequestPage from './features/contact/order-request-page';
import HomePage from './features/home/pages/home-page';
import SettingsPage from './features/settings/settings-page';

function LegacyDeliveryPlanRedirect() {
    const { orderId } = useParams();
    const location = useLocation();
    const search = new URLSearchParams(location.search);
    search.set('panel', 'delivery-plan');
    return (
        <Navigate
            replace
            to={{
                pathname: `/purchase-orders/${encodeURIComponent(orderId ?? '')}`,
                search: search.toString(),
                hash: location.hash,
            }}
        />
    );
}

/** Same routes and layouts as Step 4. Data-router registration enables reliable unsaved-edit blocking. */
export const appRouteObjects: RouteObject[] = [
    { path: '/order-request', element: <OrderRequestPage /> },
    { path: '/', element: <HomePage /> },
    {
        element: <AppShell />,
        children: [
            { path: '/requests', element: <RequestsPage /> },
            { path: '/purchase-orders', element: <PurchaseOrdersPage /> },
            { path: '/products', element: <ProductsPage /> },
            { path: '/customers', element: <CustomersPage /> },
            { path: '/processing-issues', element: <ProcessingIssuesPage /> },
            { path: '/settings', element: <SettingsPage /> },
            { path: '*', element: <NotFoundPage /> },
        ],
    },
    {
        element: <ReviewShell />,
        children: [
            { path: '/requests/:requestId', element: <RequestReviewPage /> },
            { path: '/purchase-orders/:orderId', element: <PurchaseOrderDetailPage /> },
            { path: '/purchase-orders/:orderId/delivery-plan', element: <LegacyDeliveryPlanRedirect /> },
        ],
    },
];

/** Declarative adapter retained for embedding the route definitions in a different host. */
export function AppRoutes() {
    return useRoutes(appRouteObjects);
}
