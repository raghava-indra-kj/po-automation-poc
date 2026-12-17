import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import translations from '../../public/locales/en/common.json';
import { APP_NAME } from '@/core/app-brand';
import { syncMail } from '@/infra/api/po-automation/mail';
import { appRouteObjects } from './app-routes';
import { getPageBreadcrumb } from './layout/navigation';

// The mailbox status is shown in the Requests toolbar; route tests must never contact FastAPI.
vi.mock('@/infra/api/po-automation/mail', () => ({
    getMailStatus: vi
        .fn()
        .mockResolvedValue({
            configured: false,
            address: null,
            folder: 'INBOX',
            missingSettings: ['APP_MAIL_PASSWORD'],
            lastSync: null,
        }),
    syncMail: vi.fn(),
}));

// Reset belongs to a local-only backend route; route tests must not submit it.
vi.mock('@/infra/api/po-automation/demo', () => ({ resetDemo: vi.fn() }));

// Requests is now API-backed; route tests keep the network deterministic.
vi.mock('@/infra/api/po-automation/requests', () => ({
    listRequests: vi.fn().mockResolvedValue({ items: [], page: 1, pageSize: 20, total: 0, totalPages: 0 }),
    getRequest: vi.fn().mockImplementation(() => new Promise(() => {})),
    checkRequestDuplicate: vi.fn().mockResolvedValue({ existingOrder: null }),
    saveRequest: vi.fn(),
    acceptRequest: vi.fn(),
    rejectRequest: vi.fn(),
}));

// Processing Issues is now API-backed; route tests must never contact a real worker.
vi.mock('@/infra/api/po-automation/processing', () => ({
    listProcessingIssues: vi.fn().mockResolvedValue({ items: [], page: 1, pageSize: 20, total: 0 }),
    getProcessingJob: vi.fn().mockImplementation(() => new Promise(() => {})),
    retryProcessingJob: vi.fn(),
}));

// Purchase Orders now loads from the backend; route tests must not make real HTTP requests.
vi.mock('@/infra/api/po-automation/orders', () => ({
    listOrders: vi.fn().mockResolvedValue({ items: [], page: 1, pageSize: 20, total: 0, totalPages: 0 }),
    getOrder: vi.fn().mockImplementation(() => new Promise(() => {})),
}));

// Products is API-backed; route tests keep the network deterministic.
vi.mock('@/infra/api/po-automation/products', () => ({
    listProducts: vi.fn().mockResolvedValue({ items: [], page: 1, pageSize: 20, total: 0, totalPages: 0 }),
    getProduct: vi.fn().mockImplementation(() => new Promise(() => {})),
    createProduct: vi.fn(),
    updateProduct: vi.fn(),
    deleteProduct: vi.fn(),
}));

// Customers is API-backed; route tests keep the network deterministic.
vi.mock('@/infra/api/po-automation/customer-master', () => ({
    listCustomerMaster: vi.fn().mockResolvedValue({ items: [], page: 1, pageSize: 20, total: 0, totalPages: 0 }),
    getCustomer: vi.fn().mockImplementation(() => new Promise(() => {})),
    createCustomer: vi.fn(),
    updateCustomer: vi.fn(),
    deleteCustomer: vi.fn(),
}));

const testI18n = i18next.createInstance();

beforeAll(async () => {
    await testI18n.init({
        lng: 'en',
        fallbackLng: 'en',
        resources: { en: { common: translations } },
        defaultNS: 'common',
        interpolation: { escapeValue: false },
    });
});

function renderRoute(route: string) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const router = createMemoryRouter(appRouteObjects, { initialEntries: [route] });
    return render(
        <I18nextProvider i18n={testI18n}>
            <QueryClientProvider client={client}>
                <RouterProvider router={router} />
            </QueryClientProvider>
        </I18nextProvider>,
    );
}

describe('application shell routes', () => {
    beforeEach(() => window.localStorage.clear());

    it('keeps utilities in the main header and only the title and page actions in the secondary bar', () => {
        renderRoute('/requests');
        expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();
        const header = screen.getByRole('link', { name: APP_NAME }).closest('header')!;
        expect(within(header).getByRole('link', { name: APP_NAME })).toBeInTheDocument();
        expect(within(header).getByRole('link', { name: APP_NAME })).toHaveAttribute('href', '/');
        expect(within(header).queryByRole('navigation')).not.toBeInTheDocument();
        expect(within(header).getByRole('button', { name: 'Reset Demo Data' })).toBeInTheDocument();
        expect(within(header).getByText('Administrator')).toBeInTheDocument();
        expect(within(header).getByText('admin@gmail.com')).toBeInTheDocument();
        const pageBar = screen.getByRole('heading', { level: 1, name: 'Requests' }).closest('header')!;
        expect(within(pageBar).queryByRole('navigation')).not.toBeInTheDocument();
        expect(within(pageBar).queryByRole('link')).not.toBeInTheDocument();
        expect(within(pageBar).queryByRole('button', { name: 'Sync Emails' })).not.toBeInTheDocument();
        const toolbar = screen
            .getByRole('button', { name: 'New Purchase Order' })
            .closest<HTMLElement>('.po-list-toolbar-actions')!;
        expect(within(toolbar).getByRole('button', { name: 'Sync Emails' })).toBeInTheDocument();
        expect(within(pageBar).queryByRole('button', { name: 'New Purchase Order' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'New Purchase Order' })).toBeInTheDocument();
    });

    it('opens the existing upload dialog on Requests from the Purchase Orders toolbar', async () => {
        const user = userEvent.setup();
        renderRoute('/purchase-orders');
        const search = screen.getByRole('searchbox', { name: 'Search purchase orders' });
        expect(
            within(search.closest('.po-list-toolbar-search-actions')!).getByRole('button', {
                name: 'New Purchase Order',
            }),
        ).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'New Purchase Order' }));
        expect(await screen.findByRole('dialog', { name: 'Upload Purchase Order' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { level: 1, name: 'Requests', hidden: true })).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        const rail = screen.getByRole('navigation', { name: 'Primary navigation' });
        await user.click(within(rail).getByRole('link', { name: 'Purchase Orders' }));
        await user.click(within(rail).getByRole('link', { name: 'Requests' }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('opens the upload dialog directly from the Requests toolbar', async () => {
        const user = userEvent.setup();
        renderRoute('/requests');
        const search = screen.getByRole('searchbox', { name: 'Search requests' });
        expect(
            within(search.closest('.po-list-toolbar-search-actions')!).getByRole('button', {
                name: 'New Purchase Order',
            }),
        ).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'New Purchase Order' }));
        expect(await screen.findByRole('dialog', { name: 'Upload Purchase Order' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { level: 1, name: 'Requests', hidden: true })).toBeInTheDocument();
    });

    it('uses a fixed rail, ignores old collapse preferences, and shows full labels on hover', async () => {
        window.localStorage.setItem('po.sidebar.collapsed', 'true');
        const user = userEvent.setup();
        renderRoute('/requests');
        expect(screen.queryByRole('button', { name: /sidebar|navigation/i })).not.toBeInTheDocument();
        const rail = screen.getByRole('navigation', { name: 'Primary navigation' });
        expect(within(rail).getAllByRole('link')).toHaveLength(6);
        expect(within(rail).getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
        expect(within(rail).queryByRole('button')).not.toBeInTheDocument();
        fireEvent.pointerMove(document.body, { pointerType: 'mouse' });
        await user.hover(within(rail).getByRole('link', { name: 'Purchase Orders' }));
        expect(await screen.findByRole('tooltip')).toHaveTextContent('Purchase Orders');
    });

    it('shows rail tooltips on keyboard focus and dismisses with Escape', async () => {
        const user = userEvent.setup();
        renderRoute('/requests');
        const destination = screen.getByRole('link', { name: 'Purchase Orders' });
        for (let index = 0; index < 10 && document.activeElement !== destination; index++) await user.tab();
        expect(destination).toHaveFocus();
        expect(await screen.findByRole('tooltip')).toHaveTextContent('Purchase Orders');
        await user.keyboard('{Escape}');
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });

    it('opens the home page when the console logo is clicked', async () => {
        // The browser provides viewport observers; jsdom does not.
        vi.stubGlobal(
            'IntersectionObserver',
            class {
                observe() {}
                unobserve() {}
                disconnect() {}
            },
        );
        try {
            const user = userEvent.setup();
            renderRoute('/requests');
            await user.click(screen.getByRole('link', { name: APP_NAME }));
            expect(
                await screen.findByRole('heading', { level: 1, name: /messy purchase orders/i }),
            ).toBeInTheDocument();
            expect(screen.getAllByRole('link', { name: /Open App/ })[0]).toHaveAttribute('href', '/requests');
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('navigates between the real rail destinations', async () => {
        const user = userEvent.setup();
        renderRoute('/requests');
        await user.click(screen.getByRole('link', { name: 'Purchase Orders' }));
        expect(screen.getByRole('heading', { level: 1, name: 'Purchase Orders' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Purchase Orders' })).toHaveAttribute('aria-current', 'page');

        await user.click(screen.getByRole('link', { name: 'Products' }));
        expect(screen.getByRole('heading', { level: 1, name: 'Products' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Products' })).toHaveAttribute('aria-current', 'page');

        await user.click(screen.getByRole('link', { name: 'Customers' }));
        expect(screen.getByRole('heading', { level: 1, name: 'Customers' })).toBeInTheDocument();

        await user.click(screen.getByRole('link', { name: 'Processing Issues' }));
        expect(screen.getByRole('heading', { level: 1, name: 'Processing Issues' })).toBeInTheDocument();
    });

    it('opens a separate demo-reset dialog without adding another business route', async () => {
        const user = userEvent.setup();
        renderRoute('/requests');
        await user.click(screen.getByRole('button', { name: 'Reset Demo Data' }));
        expect(screen.getByRole('dialog', { name: 'Reset Demo Data' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
    });

    it('keeps primary navigation visible for Request Review', () => {
        renderRoute('/requests/42');
        expect(screen.getByRole('heading', { level: 1, name: 'Review Request' })).toBeInTheDocument();
        expect(screen.getByRole('navigation', { name: 'Primary navigation' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Back to Requests' })).toHaveAttribute('href', '/requests');
    });

    it('uses the shared detail workspace and keeps navigation for confirmed orders', () => {
        renderRoute('/purchase-orders/8');
        expect(screen.getByRole('heading', { level: 1, name: 'Purchase Order' })).toBeInTheDocument();
        expect(screen.getByRole('navigation', { name: 'Primary navigation' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Back to Purchase Orders' })).toHaveAttribute(
            'href',
            '/purchase-orders',
        );
    });

    it('shows a real not-found state for unknown paths', () => {
        renderRoute('/not-a-real-screen');
        expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
    });

    it('explains missing email settings from the Requests toolbar instead of syncing', async () => {
        const user = userEvent.setup();
        renderRoute('/requests');
        const button = screen.getByRole('button', { name: 'Sync Emails' });
        await waitFor(() => expect(button).toBeEnabled());
        await user.click(button);
        expect(await screen.findByRole('alert')).toHaveTextContent('Email is not set up.');
        expect(screen.getByText('APP_MAIL_PASSWORD')).toBeInTheDocument();
        expect(syncMail).not.toHaveBeenCalled();
    });

    it('keeps email controls out of the immersive review layout', () => {
        renderRoute('/requests/42');
        expect(screen.queryByRole('button', { name: 'Sync Emails' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Reset Demo Data' })).toBeInTheDocument();
        expect(screen.getByRole('navigation', { name: 'Primary navigation' })).toBeInTheDocument();
    });
});

describe('breadcrumb route resolution', () => {
    it('keeps request and order detail routes within the correct navigation group', () => {
        expect(getPageBreadcrumb('/requests/123')).toMatchObject({
            parent: { to: '/requests' },
            titleKey: 'pages.requestReview.title',
        });
        expect(getPageBreadcrumb('/purchase-orders/123')).toMatchObject({
            parent: { to: '/purchase-orders' },
            titleKey: 'pages.purchaseOrderDetail.title',
        });
    });
});
