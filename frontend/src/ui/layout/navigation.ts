import { ClipboardList, Inbox, Package, Settings, TriangleAlert, Users } from 'lucide-react';

/** Keeps the primary navigation small and independent of future feature modules. */
export const primaryNavigation = [
    { to: '/purchase-orders', titleKey: 'navigation.purchaseOrders', icon: ClipboardList, tone: 'orders' },
    { to: '/requests', titleKey: 'navigation.requests', icon: Inbox, tone: 'requests' },
    { to: '/products', titleKey: 'navigation.products', icon: Package, tone: 'products' },
    { to: '/customers', titleKey: 'navigation.customers', icon: Users, tone: 'customers' },
    { to: '/processing-issues', titleKey: 'navigation.processingIssues', icon: TriangleAlert, tone: 'issues' },
    { to: '/settings', titleKey: 'navigation.settings', icon: Settings, tone: 'settings' },
] as const;

/** Resolves a readable breadcrumb for both standard and immersive routes. */
export function getPageBreadcrumb(pathname: string) {
    if (/^\/requests\/[^/]+\/?$/.test(pathname)) {
        return { parent: primaryNavigation[1], titleKey: 'pages.requestReview.title' } as const;
    }

    if (/^\/purchase-orders\/[^/]+\/delivery-plan\/?$/.test(pathname)) {
        return { parent: primaryNavigation[0], titleKey: 'pages.deliveryPlanning.title' } as const;
    }

    if (/^\/purchase-orders\/[^/]+\/?$/.test(pathname)) {
        return { parent: primaryNavigation[0], titleKey: 'pages.purchaseOrderDetail.title' } as const;
    }

    const navigationItem = primaryNavigation.find((item) => item.to === pathname);

    if (navigationItem) {
        return { parent: null, titleKey: navigationItem.titleKey } as const;
    }

    return { parent: null, titleKey: 'pages.notFound.title' } as const;
}
