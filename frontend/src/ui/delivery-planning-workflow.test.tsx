import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, ApiErrorKind } from '@/infra/api/api-error';
import type { DeliveryPlanInput, DeliveryPlanningDetails } from '@/infra/api/po-automation/contracts/delivery-plans';
import type { OrderDetails, OrderList } from '@/infra/api/po-automation/contracts/orders';
import type { RequestDetails } from '@/infra/api/po-automation/contracts/requests';
import {
    confirmDeliveryPlan,
    getDeliveryPlanning,
    saveDeliveryPlanDraft,
    suggestDeliveryPlan,
} from '@/infra/api/po-automation/delivery-plans';
import { getOrder, listOrders } from '@/infra/api/po-automation/orders';
import { getRequest } from '@/infra/api/po-automation/requests';
import translations from '../../public/locales/en/common.json';
import demoSamples from '../../../backend/src/po_automation/features/demo/sample-orders.json';
import { appRouteObjects } from './app-routes';
import { poQueryKeys } from './query/po-query-keys';

vi.mock('@/infra/api/po-automation/delivery-plans', () => ({
    getDeliveryPlanning: vi.fn(),
    saveDeliveryPlanDraft: vi.fn(),
    confirmDeliveryPlan: vi.fn(),
    suggestDeliveryPlan: vi.fn(),
}));
vi.mock('@/infra/api/po-automation/orders', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/infra/api/po-automation/orders')>()),
    getOrder: vi.fn(),
    listOrders: vi.fn(),
}));
vi.mock('@/infra/api/po-automation/requests', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/infra/api/po-automation/requests')>()),
    getRequest: vi.fn(),
}));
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
vi.mock('./features/requests/review/request-document-viewer', () => ({
    RequestDocumentViewer: ({ onClose }: { onClose: () => void }) => (
        <section aria-label="Original Document">
            <button type="button" onClick={onClose}>
                Close document preview
            </button>
        </section>
    ),
}));

const i18n = i18next.createInstance();
const orderId = 44;
const orderPath = `/purchase-orders/${orderId}`;
const plannerSearch = '?panel=delivery-plan';
const plannerPath = orderPath + plannerSearch;
const firstArrival = '2026-11-12';
const secondArrival = '2026-11-19';
const timestamp = '2026-11-05T10:24:00+00:00';
const acceptedLine = {
    id: 5501,
    lineNumber: 10,
    productId: 5,
    productImageUrl: null,
    productCode: 'ADH-1',
    description: 'Adhesive A',
    quantity: '56.000',
    uom: 'EA',
    planningUom: 'EA',
    shipperSizeSnapshot: 8,
    packingPolicy: 'FULL_SHIPPERS',
} as const;
const basePlanning: DeliveryPlanningDetails = {
    orderId,
    poNumber: 'PO-M2-44',
    buyerName: 'Demo Distributor',
    shipToName: 'Pune warehouse',
    shipToAddress: 'Receiving bay 4, Pune',
    requestedDeliveryDate: firstArrival,
    lines: [{ ...acceptedLine }],
    plan: null,
};
const splitReason = 'Customer requested weekly deliveries.';
let saved: DeliveryPlanningDetails;
let sourceInstructions: string | null;

function summary() {
    return saved.plan ? { status: saved.plan.status, deliveryCount: saved.plan.deliveries.length } : null;
}

function orderDetails(): OrderDetails {
    return {
        contactSubmission: null,
        productImages: {},
        id: orderId,
        sourceRequestId: 11,
        sourceRequestReference: 'REQ-7K9M2X8P4Q6D',
        po: {
            poNumber: basePlanning.poNumber,
            poDate: '2026-11-05',
            currency: 'INR',
            buyer: { name: basePlanning.buyerName, address: null, gstin: null },
            supplier: { name: 'Demo Supplier', address: null, gstin: null },
            billTo: { name: null, address: null },
            shipTo: { name: basePlanning.shipToName, address: basePlanning.shipToAddress },
            items: [
                {
                    lineNumber: acceptedLine.lineNumber,
                    productCode: acceptedLine.productCode,
                    description: acceptedLine.description,
                    hsnCode: null,
                    quantity: acceptedLine.quantity,
                    uom: acceptedLine.uom,
                    unitPrice: '10.0000',
                    taxRate: null,
                    lineAmount: '560.00',
                },
            ],
            totals: { subtotal: '560.00', taxAmount: null, grandTotal: '560.00' },
            requestedDeliveryDate: firstArrival,
            deliveryInstructions: sourceInstructions,
            paymentTerms: null,
            notes: null,
        },
        acceptedAt: timestamp,
        createdAt: timestamp,
        updatedAt: timestamp,
        resolutions: [],
        customer: null,
        shipToAddress: null,
        deliveryPlan: summary(),
    };
}

function orderList(): OrderList {
    return {
        items: [
            {
                id: orderId,
                sourceRequestId: 11,
                poNumber: basePlanning.poNumber,
                poDate: '2026-11-05',
                buyerName: basePlanning.buyerName,
                supplierName: 'Demo Supplier',
                grandTotal: '560.00',
                currency: 'INR',
                acceptedAt: timestamp,
                createdAt: timestamp,
                itemCount: 1,
                requestedDeliveryDate: firstArrival,
                paymentTerms: null,
                shipToName: basePlanning.shipToName,
                deliveryPlan: summary(),
            },
        ],
        page: 1,
        pageSize: 20,
        total: 1,
        totalPages: 1,
    };
}

function allocation(quantity: string) {
    return { purchaseOrderItemId: acceptedLine.id, quantity };
}

function delivery(quantity: string, date: string) {
    return { plannedDeliveryDate: date, notes: null, items: [allocation(quantity)] };
}

function persistPlan(body: DeliveryPlanInput, confirmed: boolean): DeliveryPlanningDetails {
    saved = {
        ...saved,
        plan: {
            id: 1,
            status: confirmed ? 'CONFIRMED' : 'DRAFT',
            revision: (saved.plan?.revision ?? 0) + 1,
            splitReason: body.splitReason ?? null,
            confirmedAt: confirmed ? timestamp : null,
            createdAt: timestamp,
            updatedAt: timestamp,
            deliveries: body.deliveries.map((planned, index) => ({
                id: index + 10,
                sequenceNo: index + 1,
                plannedDeliveryDate: planned.plannedDeliveryDate ?? null,
                notes: planned.notes ?? null,
                items: planned.items.map((item, itemIndex) => ({ ...item, id: 100 + index * 10 + itemIndex })),
            })),
        },
    };
    return structuredClone(saved);
}

beforeAll(async () => {
    await i18n.init({
        lng: 'en',
        fallbackLng: 'en',
        defaultNS: 'common',
        resources: { en: { common: translations } },
        interpolation: { escapeValue: false },
    });
});

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 6, 12));
    vi.clearAllMocks();
    localStorage.clear();
    saved = structuredClone(basePlanning);
    sourceInstructions = null;
    vi.mocked(getOrder).mockImplementation(async () => orderDetails());
    vi.mocked(listOrders).mockImplementation(async () => orderList());
    vi.mocked(getDeliveryPlanning).mockImplementation(async () => structuredClone(saved));
    vi.mocked(saveDeliveryPlanDraft)
        .mockReset()
        .mockImplementation(async (_id, body) => persistPlan(body, false));
    vi.mocked(confirmDeliveryPlan).mockImplementation(async (_id, body) => persistPlan(body, true));
    vi.mocked(getRequest).mockResolvedValue({
        document: { originalFilename: 'Original PO.pdf', mimeType: 'application/pdf' },
    } as RequestDetails);
});
afterEach(() => vi.useRealTimers());

function renderFlow(path = plannerPath, staleTime = Infinity, cachedPlan?: DeliveryPlanningDetails) {
    // Keep list and detail responses fresh until a mutation invalidates them.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime } } });
    if (cachedPlan) client.setQueryData(poQueryKeys.orders.deliveryPlan(orderId), cachedPlan);
    const router = createMemoryRouter(appRouteObjects, { initialEntries: [path] });
    render(
        <I18nextProvider i18n={i18n}>
            <QueryClientProvider client={client}>
                <RouterProvider router={router} />
            </QueryClientProvider>
        </I18nextProvider>,
    );
    return router;
}

type User = ReturnType<typeof userEvent.setup>;

function allocationName(shipmentNumber: number) {
    return `Quantity in this shipment for ${acceptedLine.description} (line ${acceptedLine.lineNumber}, shipment ${shipmentNumber})`;
}

function allocationInput(deliveryNumber: number) {
    return screen.getByRole('textbox', { name: allocationName(deliveryNumber) });
}

async function selectShipment(user: User, number: number) {
    await user.click(screen.getByRole('button', { name: `Shipment ${number}` }));
}

async function enterQuantity(user: User, deliveryNumber: number, quantity: string) {
    await selectShipment(user, deliveryNumber);
    const input = allocationInput(deliveryNumber);
    await user.clear(input);
    if (quantity) await user.type(input, quantity);
}

async function enterSecondArrival(user: User) {
    const field = screen.getAllByRole('group', { name: 'Expected delivery date' })[0];
    for (const [part, digits] of [
        ['month', '11'],
        ['day', '19'],
        ['year', '2026'],
    ]) {
        await user.click(within(field).getByRole('spinbutton', { name: new RegExp(part, 'i') }));
        await user.keyboard(digits);
    }
}

describe('delivery planning across accepted purchase order routes', () => {
    it.each(['01', '02', '03', '04', '05'])('reviews approved demo PO %s in the shipment editor', async (number) => {
        const user = userEvent.setup();
        type DemoOrder = {
            id: string;
            deliveryDate: string;
            instructions: string;
            lines: { accepted: { sku: string; qty: number } | null }[];
            plan: { reason: string; deliveries: { date: string; quantities: number[] }[] };
        };
        const order = (demoSamples.orders as unknown as DemoOrder[]).find((row) => row.id === number)!;
        sourceInstructions = order.instructions;
        saved.requestedDeliveryDate = order.deliveryDate;
        // The accepted order: lines removed in review are gone and quantities are in our units.
        const accepted = order.lines.flatMap((item, index) =>
            item.accepted ? [{ ...item.accepted, lineNumber: index + 1 }] : [],
        );
        saved.lines = accepted.map((item, index) => {
            const product = demoSamples.products[item.sku as keyof typeof demoSamples.products];
            return {
                ...acceptedLine,
                id: index + 1,
                lineNumber: item.lineNumber,
                productId: index + 1,
                productCode: item.sku,
                description: product.name,
                quantity: String(item.qty),
                uom: product.unit,
                planningUom: product.unit,
                shipperSizeSnapshot: product.perShipper,
                // A quantity kept as ordered is accepted with part cartons allowed.
                packingPolicy:
                    item.qty % product.perShipper ? ('PARTIAL_ALLOWED' as const) : ('FULL_SHIPPERS' as const),
            };
        });
        vi.mocked(suggestDeliveryPlan).mockResolvedValueOnce({
            status: 'ready',
            orderId,
            baseRevision: null,
            splitReason: order.plan.deliveries.length > 1 ? order.plan.reason : null,
            deliveries: order.plan.deliveries.map((shipment) => ({
                plannedDeliveryDate: shipment.date,
                notes: null,
                items: shipment.quantities.flatMap((quantity, index) =>
                    quantity ? [{ purchaseOrderItemId: index + 1, quantity: String(quantity) }] : [],
                ),
            })),
        });
        renderFlow();
        await user.click(await screen.findByRole('button', { name: 'Auto Plan' }));
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByText(sourceInstructions)).toBeVisible();
        expect(saveDeliveryPlanDraft).not.toHaveBeenCalled();
        // One row header per shipment; its date and items share the table with the others.
        expect(within(dialog).getAllByRole('rowheader')).toHaveLength(order.plan.deliveries.length);
        await user.click(within(dialog).getByRole('button', { name: 'Apply Plan' }));
        expect(saveDeliveryPlanDraft).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Save draft' }));
        await waitFor(() => expect(saveDeliveryPlanDraft).toHaveBeenCalledTimes(1));
        const body = vi.mocked(saveDeliveryPlanDraft).mock.calls[0][1];
        expect(body.deliveries.map((row) => row.plannedDeliveryDate)).toEqual(
            order.plan.deliveries.map((row) => row.date),
        );
        expect(
            body.deliveries.map((row) =>
                saved.lines.map(
                    (line) => row.items.find((item) => item.purchaseOrderItemId === line.id)?.quantity ?? '0',
                ),
            ),
        ).toEqual(order.plan.deliveries.map((row) => row.quantities.map(String)));
    });

    it.each([false, true])(
        'previews and applies an AI proposal with multiple=%s before explicitly saving',
        async (multiple) => {
            const user = userEvent.setup();
            const shipments = multiple
                ? [delivery('32', firstArrival), delivery('24', secondArrival)]
                : [delivery('56', firstArrival)];
            const proposed = shipments.map((shipment, index) =>
                index === 0 ? { ...shipment, notes: 'Receiving window 09:00 to 12:00.' } : shipment,
            );
            vi.mocked(suggestDeliveryPlan).mockResolvedValueOnce({
                status: 'ready',
                orderId,
                baseRevision: null,
                splitReason: multiple ? splitReason : null,
                deliveries: proposed,
            });
            renderFlow();
            const auto = await screen.findByRole('button', { name: 'Auto Plan' });
            await user.clear(allocationInput(1));
            await user.type(allocationInput(1), '8');
            await user.click(auto);
            const preview = await screen.findByRole('dialog', { name: 'Confirm AI-Generated Shipment Plan' });
            expect(within(preview).getAllByText(/Adhesive A/)[0]).toBeVisible();
            expect(within(preview).getByText(/Receiving window 09:00 to 12:00/)).toBeVisible();
            expect(saveDeliveryPlanDraft).not.toHaveBeenCalled();
            expect(confirmDeliveryPlan).not.toHaveBeenCalled();
            await user.click(within(preview).getByRole('button', { name: 'Cancel' }));
            expect(allocationInput(1)).toHaveValue('8');
            vi.mocked(suggestDeliveryPlan).mockResolvedValueOnce({
                status: 'ready',
                orderId,
                baseRevision: null,
                splitReason: multiple ? splitReason : null,
                deliveries: proposed,
            });
            // The button is replaced while planning, so find it again.
            await user.click(screen.getByRole('button', { name: 'Auto Plan' }));
            await user.click(await screen.findByRole('button', { name: 'Apply Plan' }));
            expect(allocationInput(1)).toHaveValue(multiple ? '32' : '56');
            expect(screen.getByRole('textbox', { name: 'Shipment notes' })).toHaveValue(
                'Receiving window 09:00 to 12:00.',
            );
            expect(saveDeliveryPlanDraft).not.toHaveBeenCalled();
            expect(confirmDeliveryPlan).not.toHaveBeenCalled();
            if (multiple) {
                await selectShipment(user, 2);
                expect(allocationInput(2)).toHaveValue('24');
            }
            await user.click(screen.getByRole('button', { name: 'Save draft' }));
            await waitFor(() => expect(saveDeliveryPlanDraft).toHaveBeenCalledTimes(1));
            expect(vi.mocked(saveDeliveryPlanDraft).mock.calls[0][1].deliveries).toHaveLength(multiple ? 2 : 1);
            await screen.findByText('Draft saved.');
            await user.click(screen.getByRole('button', { name: 'Confirm plan' }));
            await waitFor(() => expect(confirmDeliveryPlan).toHaveBeenCalledTimes(1));
            expect(vi.mocked(confirmDeliveryPlan).mock.calls[0][1].deliveries[0]).toMatchObject({
                notes: 'Receiving window 09:00 to 12:00.',
            });
            expect(vi.mocked(confirmDeliveryPlan).mock.calls[0][1].deliveries[0]).not.toHaveProperty('carrier');
        },
    );

    it('offers retry after AI failure and displays clarification without an apply action', async () => {
        const user = userEvent.setup();
        vi.mocked(suggestDeliveryPlan)
            .mockRejectedValueOnce(new Error('Provider unavailable'))
            .mockResolvedValueOnce({
                status: 'needs_clarification',
                orderId,
                baseRevision: null,
                issues: [{ question: 'Confirm the second delivery date.', options: [] }],
            });
        renderFlow();
        await user.click(await screen.findByRole('button', { name: 'Auto Plan' }));
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'Auto Plan could not build the shipments. Try again.',
        );
        await user.click(screen.getByRole('button', { name: 'Retry' }));
        const dialog = await screen.findByRole('dialog', { name: 'Delivery details need clarification' });
        expect(within(dialog).getByText('Confirm the second delivery date.')).toBeVisible();
        expect(within(dialog).queryByRole('button', { name: 'Apply Plan' })).not.toBeInTheDocument();
        await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
        expect(allocationInput(1)).toHaveValue('56');
        expect(saveDeliveryPlanDraft).not.toHaveBeenCalled();
    });

    it('lets the reviewer answer the questions and plan again, sending the answers with the next attempt', async () => {
        const user = userEvent.setup();
        vi.mocked(suggestDeliveryPlan).mockResolvedValueOnce({
            status: 'needs_clarification',
            orderId,
            baseRevision: null,
            issues: [
                { question: 'Which date should receive line 2?', options: [] },
                { question: 'May line 4 ship as a partial carton?', options: [] },
            ],
        });
        renderFlow();
        await user.click(await screen.findByRole('button', { name: 'Auto Plan' }));
        const dialog = await screen.findByRole('dialog', { name: 'Delivery details need clarification' });
        const again = within(dialog).getByRole('button', { name: /^Plan again/ });
        expect(again).toBeDisabled();
        await user.type(
            within(dialog).getByRole('textbox', { name: 'Your answer to: Which date should receive line 2?' }),
            'The first date.',
        );
        expect(again).toBeEnabled();
        vi.mocked(suggestDeliveryPlan).mockResolvedValueOnce({
            status: 'needs_clarification',
            orderId,
            baseRevision: null,
            issues: [{ question: 'Confirm the second delivery date.', options: [] }],
        });
        await user.click(again);
        expect(await screen.findByText('Confirm the second delivery date.')).toBeVisible();
        expect(vi.mocked(suggestDeliveryPlan).mock.calls.at(-1)?.[2]).toEqual([
            { question: 'Which date should receive line 2?', answer: 'The first date.' },
        ]);
    });

    it('offers the model suggested answers as choices and sends the chosen one', async () => {
        const user = userEvent.setup();
        vi.mocked(suggestDeliveryPlan).mockResolvedValueOnce({
            status: 'needs_clarification',
            orderId,
            baseRevision: null,
            issues: [
                {
                    question: 'Which date should receive line 2?',
                    options: ['Ship all of line 2 on 18 Nov', 'Ship all of line 2 on 25 Nov'],
                },
            ],
        });
        renderFlow();
        await user.click(await screen.findByRole('button', { name: 'Auto Plan' }));
        const dialog = await screen.findByRole('dialog', { name: 'Delivery details need clarification' });
        expect(within(dialog).getByText('Auto Plan needs your decision on 1 point.')).toBeVisible();
        const choices = within(dialog).getByRole('radiogroup', { name: 'Suggested answers' });
        expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: 'Plan again · 0 of 1 answered' })).toBeDisabled();
        await user.click(within(choices).getByRole('radio', { name: 'Ship all of line 2 on 25 Nov' }));
        vi.mocked(suggestDeliveryPlan).mockResolvedValueOnce({
            status: 'needs_clarification',
            orderId,
            baseRevision: null,
            issues: [{ question: 'Confirm the second delivery date.', options: [] }],
        });
        await user.click(within(dialog).getByRole('button', { name: 'Plan again · 1 of 1 answered' }));
        expect(await screen.findByText('Confirm the second delivery date.')).toBeVisible();
        expect(vi.mocked(suggestDeliveryPlan).mock.calls.at(-1)?.[2]).toEqual([
            { question: 'Which date should receive line 2?', answer: 'Ship all of line 2 on 25 Nov' },
        ]);
    });

    it('lets the reviewer write their own answer instead of a suggestion', async () => {
        const user = userEvent.setup();
        vi.mocked(suggestDeliveryPlan).mockResolvedValueOnce({
            status: 'needs_clarification',
            orderId,
            baseRevision: null,
            issues: [{ question: 'Which date should receive line 2?', options: ['Ship all of line 2 on 18 Nov'] }],
        });
        renderFlow();
        await user.click(await screen.findByRole('button', { name: 'Auto Plan' }));
        const dialog = await screen.findByRole('dialog', { name: 'Delivery details need clarification' });
        await user.click(within(dialog).getByRole('radio', { name: 'Write my own answer' }));
        await user.type(
            within(dialog).getByRole('textbox', { name: 'Your answer to: Which date should receive line 2?' }),
            'Split it across both dates.',
        );
        vi.mocked(suggestDeliveryPlan).mockResolvedValueOnce({
            status: 'needs_clarification',
            orderId,
            baseRevision: null,
            issues: [{ question: 'Confirm the second delivery date.', options: [] }],
        });
        await user.click(within(dialog).getByRole('button', { name: 'Plan again · 1 of 1 answered' }));
        await screen.findByText('Confirm the second delivery date.');
        expect(vi.mocked(suggestDeliveryPlan).mock.calls.at(-1)?.[2]).toEqual([
            { question: 'Which date should receive line 2?', answer: 'Split it across both dates.' },
        ]);
    });

    it('keeps the unanswered questions beside the banner when the reviewer plans manually', async () => {
        const user = userEvent.setup();
        vi.mocked(suggestDeliveryPlan).mockResolvedValueOnce({
            status: 'needs_clarification',
            orderId,
            baseRevision: null,
            issues: [{ question: 'Which date should receive line 2?', options: [] }],
        });
        renderFlow();
        const banner = within(await screen.findByRole('region', { name: 'Auto Plan Shipment' }));
        await user.click(banner.getByRole('button', { name: 'Auto Plan' }));
        const dialog = await screen.findByRole('dialog', { name: 'Delivery details need clarification' });
        await user.click(within(dialog).getByRole('button', { name: 'Plan manually' }));
        expect(screen.queryByRole('dialog', { name: 'Delivery details need clarification' })).not.toBeInTheDocument();
        expect(banner.getByText('Which date should receive line 2?')).toBeVisible();
        expect(banner.getByText(/Plan the shipments yourself/)).toBeVisible();
        expect(allocationInput(1)).toHaveValue('56');
    });

    it('shows a friendly failure beside the banner with the exact backend error to copy, and retries', async () => {
        const user = userEvent.setup();
        vi.mocked(suggestDeliveryPlan)
            .mockRejectedValueOnce(
                new ApiError({
                    kind: ApiErrorKind.Http,
                    service: 'po-automation',
                    status: 502,
                    code: 'ai.provider_unavailable',
                    title: 'AI provider unavailable',
                    detail: 'The AI provider returned HTTP 503: model overloaded.',
                    requestId: 'req-7f3a',
                }),
            )
            .mockResolvedValueOnce({
                status: 'needs_clarification',
                orderId,
                baseRevision: null,
                issues: [{ question: 'Confirm the second delivery date.', options: [] }],
            });
        renderFlow();
        const banner = within(await screen.findByRole('region', { name: 'Auto Plan Shipment' }));
        await user.click(banner.getByRole('button', { name: 'Auto Plan' }));

        // Plain wording for the user; the backend's own words are only in the copied report.
        expect(await banner.findByRole('alert')).toHaveTextContent(
            'Auto Plan could not build the shipments. Try again.',
        );
        expect(banner.queryByText(/model overloaded/)).not.toBeInTheDocument();
        await user.click(banner.getByRole('button', { name: 'Copy error details' }));
        const copied = await navigator.clipboard.readText();
        expect(copied).toContain('HTTP status: 502');
        expect(copied).toContain('Code: ai.provider_unavailable');
        expect(copied).toContain('Title: AI provider unavailable');
        expect(copied).toContain('Detail: The AI provider returned HTTP 503: model overloaded.');
        expect(copied).toContain('Request ID: req-7f3a');
        expect(await banner.findByRole('button', { name: 'Copied' })).toBeVisible();

        await user.click(banner.getByRole('button', { name: 'Retry' }));
        expect(await screen.findByRole('dialog', { name: 'Delivery details need clarification' })).toBeVisible();
        expect(banner.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('shows progress while auto-planning and lets the user cancel', async () => {
        const user = userEvent.setup();
        vi.mocked(suggestDeliveryPlan).mockImplementationOnce(() => new Promise(() => undefined));
        renderFlow();
        const banner = within(await screen.findByRole('region', { name: 'Auto Plan Shipment' }));
        await user.click(banner.getByRole('button', { name: 'Auto Plan' }));
        expect(await banner.findByRole('status')).toHaveTextContent('Auto-planning your shipments…');
        expect(banner.getByRole('progressbar')).toBeVisible();
        await user.click(banner.getByRole('button', { name: 'Cancel' }));
        expect(banner.queryByRole('progressbar')).not.toBeInTheDocument();
        expect(banner.getByRole('button', { name: 'Auto Plan' })).toBeEnabled();
    });

    it('cancels generation and ignores a late response', async () => {
        const user = userEvent.setup();
        let finish!: (value: Awaited<ReturnType<typeof suggestDeliveryPlan>>) => void;
        vi.mocked(suggestDeliveryPlan).mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    finish = resolve;
                }),
        );
        renderFlow();
        await user.click(await screen.findByRole('button', { name: 'Auto Plan' }));
        expect(screen.getByRole('button', { name: 'Confirm plan' })).toBeDisabled();
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(vi.mocked(suggestDeliveryPlan).mock.calls.at(-1)?.[1]?.aborted).toBe(true);
        await act(async () =>
            finish({
                status: 'ready',
                orderId,
                baseRevision: null,
                splitReason: null,
                deliveries: [delivery('56', firstArrival)],
            }),
        );
        expect(screen.queryByRole('button', { name: 'Apply Plan' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Confirm plan' })).toBeEnabled();
    });

    it('rejects a stale AI proposal and directs the reviewer to reload', async () => {
        const user = userEvent.setup();
        vi.mocked(suggestDeliveryPlan).mockResolvedValueOnce({
            status: 'ready',
            orderId,
            baseRevision: 2,
            splitReason: null,
            deliveries: [delivery('56', firstArrival)],
        });
        renderFlow();
        await user.click(await screen.findByRole('button', { name: 'Auto Plan' }));
        expect(await screen.findByRole('button', { name: 'Reload saved plan' })).toBeVisible();
        expect(screen.queryByRole('button', { name: 'Apply Plan' })).not.toBeInTheDocument();
        expect(saveDeliveryPlanDraft).not.toHaveBeenCalled();
    });

    it('confirms one full delivery from the order list and refreshes the existing order views', async () => {
        const user = userEvent.setup();
        const router = renderFlow('/purchase-orders');
        expect(await screen.findByText('Not planned')).toBeVisible();
        await user.click(screen.getByRole('link', { name: basePlanning.buyerName }));
        const plan = await screen.findByRole('button', { name: 'Plan deliveries' });
        expect(plan.closest('header')).toContainElement(screen.getByRole('button', { name: 'Sync with ERP' }));
        expect(plan.closest('header')).toContainElement(screen.getByText('Delivery plan: Not planned'));
        await user.click(plan);
        expect(router.state.location.pathname).toBe(orderPath);
        expect(router.state.location.search).toBe(plannerSearch);
        const items = within(screen.getByRole('region', { name: 'Order items' })).getByRole('grid');
        expect(within(items).getByText(acceptedLine.description)).toBeVisible();
        expect(within(items).getByText('56 EA')).toBeVisible();
        expect(await screen.findByRole('radio', { name: 'Single shipment' })).toBeChecked();
        expect(screen.getByText('From purchase order')).toBeVisible();
        await user.click(screen.getByRole('button', { name: 'Confirm plan' }));

        await waitFor(() =>
            expect(screen.queryByRole('region', { name: 'Delivery planning' })).not.toBeInTheDocument(),
        );
        const view = await screen.findByRole('button', { name: 'View plan' });
        expect(confirmDeliveryPlan).toHaveBeenCalledWith(
            orderId,
            expect.objectContaining({ deliveries: [expect.objectContaining(delivery('56', firstArrival))] }),
        );
        expect(router.state.location.pathname).toBe(orderPath);
        expect(router.state.location.search).toBe('');
        await waitFor(() => expect(view).toHaveFocus());
        expect(view.closest('header')).toContainElement(screen.getByText('Delivery plan: Confirmed'));
        const section = within(screen.getByRole('region', { name: 'Delivery plan' }));
        expect(section.getByText('Nov 12, 2026')).toBeVisible();
        expect(section.getByText('56 EA')).toBeVisible();

        await user.click(view);
        expect(await screen.findByRole('heading', { name: 'Delivery planning' })).toBeVisible();
        expect(screen.queryByRole('button', { name: 'Confirm plan' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Save draft' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Add shipment' })).not.toBeInTheDocument();
        const navigation = within(screen.getByRole('navigation', { name: 'Primary navigation' }));
        await user.click(navigation.getByRole('link', { name: 'Purchase Orders' }));
        expect(await screen.findByText('Single shipment')).toBeVisible();
        expect(listOrders).toHaveBeenCalledTimes(2);
        expect(getOrder).toHaveBeenCalledTimes(2);
    });

    it('preserves an incomplete draft across navigation and confirms 32 plus 24 in whole packs', async () => {
        const user = userEvent.setup();
        const router = renderFlow(plannerPath, 0);
        await user.click(await screen.findByRole('radio', { name: 'Multiple shipments' }));
        expect(allocationInput(2)).toHaveValue('');
        expect(screen.getByText('All 56 assigned to Shipment 1')).toBeVisible();
        expect(screen.queryByRole('textbox', { name: allocationName(1) })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Shipment 2' })).toHaveAccessibleDescription(
            'Needs quantities and an arrival date',
        );
        expect(screen.queryByText('Shipment 2 · Needs quantities and an arrival date')).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Add shipment' }));
        expect(allocationInput(3)).toBeVisible();
        await user.click(screen.getByRole('button', { name: 'Remove shipment 3' }));
        expect(screen.queryByRole('button', { name: 'Shipment 3' })).not.toBeInTheDocument();
        await enterQuantity(user, 1, '32');
        await enterQuantity(user, 2, '');
        await enterSecondArrival(user);
        await user.click(screen.getByRole('button', { name: 'Save draft' }));
        await waitFor(() => expect(saveDeliveryPlanDraft).toHaveBeenCalledOnce());
        expect(vi.mocked(saveDeliveryPlanDraft).mock.calls[0][1].deliveries).toEqual([
            expect.objectContaining(delivery('32', firstArrival)),
            expect.objectContaining({ plannedDeliveryDate: secondArrival, items: [] }),
        ]);
        expect(await screen.findByText('Draft saved.')).toBeVisible();

        expect(router.state.location.search).toBe(plannerSearch);
        await user.click(screen.getByRole('button', { name: 'Close delivery planner' }));
        expect(router.state.location.search).toBe('');
        const continuePlanning = await screen.findByRole('button', { name: 'Continue planning' });
        expect(continuePlanning.closest('header')).toContainElement(screen.getByText('Delivery plan: Draft'));
        const readsBeforeReopen = vi.mocked(getDeliveryPlanning).mock.calls.length;
        await user.click(continuePlanning);
        expect(await screen.findByRole('textbox', { name: allocationName(1) })).toHaveValue('32');
        await waitFor(() =>
            expect(vi.mocked(getDeliveryPlanning).mock.calls.length).toBeGreaterThan(readsBeforeReopen),
        );
        await selectShipment(user, 2);
        expect(allocationInput(2)).toHaveValue('');
        expect(screen.getByText('24 left to assign · 32 in Shipment 1')).toBeVisible();

        await enterQuantity(user, 2, '25');
        await user.click(screen.getByRole('button', { name: 'Save draft' }));
        expect(saveDeliveryPlanDraft).toHaveBeenCalledOnce();
        expect(screen.getByText('1 over the accepted quantity')).toBeVisible();

        await enterQuantity(user, 1, '31');
        await user.click(screen.getByRole('button', { name: 'Confirm plan' }));
        expect(confirmDeliveryPlan).not.toHaveBeenCalled();
        expect(allocationInput(1)).toHaveAttribute('aria-invalid', 'true');
        expect(screen.getByText('Enter a reason for multiple deliveries.')).toBeVisible();

        await enterQuantity(user, 1, '32');
        await enterQuantity(user, 2, '');
        await user.click(screen.getByRole('button', { name: 'Assign remaining' }));
        expect(allocationInput(2)).toHaveValue('24');
        expect(
            screen.queryByText(/left to assign|assigned to Shipment|over the accepted quantity/),
        ).not.toBeInTheDocument();
        await user.type(screen.getByRole('textbox', { name: 'Split reason' }), splitReason);
        await user.click(screen.getByRole('button', { name: 'Confirm plan' }));
        await waitFor(() =>
            expect(screen.queryByRole('region', { name: 'Delivery planning' })).not.toBeInTheDocument(),
        );
        await screen.findByRole('button', { name: 'View plan' });
        expect(router.state.location.pathname).toBe(orderPath);
        expect(router.state.location.search).toBe('');
        expect(confirmDeliveryPlan).toHaveBeenCalledWith(
            orderId,
            expect.objectContaining({
                revision: 1,
                splitReason,
                deliveries: [
                    expect.objectContaining(delivery('32', firstArrival)),
                    expect.objectContaining(delivery('24', secondArrival)),
                ],
            }),
        );
        const section = within(screen.getByRole('region', { name: 'Delivery plan' }));
        expect(section.getAllByRole('heading', { level: 4 })).toHaveLength(2);
        for (const value of ['32 EA', '24 EA', 'Nov 19, 2026', splitReason]) {
            expect(section.getByText(value)).toBeVisible();
        }
    });

    it.each([null, '2026-10-14'])('prefills Monday for a missing or past PO date on Friday (%s)', async (requested) => {
        saved.requestedDeliveryDate = requested;
        const user = userEvent.setup();
        renderFlow();
        expect(await screen.findByText('Ready to confirm · 1 shipment')).toBeVisible();
        expect(screen.queryByRole('button', { name: 'Use next working day' })).not.toBeInTheDocument();
        if (requested) {
            expect(
                within(screen.getByRole('region', { name: 'Delivery details' })).getByText('Oct 14, 2026'),
            ).toBeVisible();
        }
        await user.click(screen.getByRole('button', { name: 'Confirm plan' }));
        await waitFor(() =>
            expect(confirmDeliveryPlan).toHaveBeenCalledWith(
                orderId,
                expect.objectContaining({ deliveries: [expect.objectContaining(delivery('56', '2026-11-09'))] }),
            ),
        );
    });

    it('lets the reviewer choose the second shipment date from the calendar', async () => {
        saved.requestedDeliveryDate = '2026-11-13';
        const user = userEvent.setup();
        renderFlow();
        await user.click(await screen.findByRole('radio', { name: 'Multiple shipments' }));
        expect(screen.queryByRole('button', { name: 'Use next working day' })).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: /open expected delivery date calendar/i }));
        await user.click(await screen.findByRole('button', { name: /November 17, 2026/ }));
        await user.click(screen.getByRole('button', { name: 'Save draft' }));
        await waitFor(() => expect(saveDeliveryPlanDraft).toHaveBeenCalledOnce());
        expect(
            vi.mocked(saveDeliveryPlanDraft).mock.calls[0][1].deliveries.map((item) => item.plannedDeliveryDate),
        ).toEqual(['2026-11-13', '2026-11-17']);
    });

    it('keeps a saved empty date until the reviewer explicitly applies the PO date', async () => {
        persistPlan({ deliveries: [{ ...delivery('56', firstArrival), plannedDeliveryDate: null }] }, false);
        const user = userEvent.setup();
        renderFlow();
        const usePo = await screen.findByRole('button', { name: 'Use PO date' });
        expect(screen.getByText('Shipment 1 · Needs an arrival date')).toBeVisible();
        await user.click(usePo);
        expect(screen.getByText('From purchase order')).toBeVisible();
        expect(screen.getByRole('spinbutton', { name: /month/i })).toHaveFocus();
        await user.click(screen.getByRole('button', { name: 'Save draft' }));
        await waitFor(() =>
            expect(saveDeliveryPlanDraft).toHaveBeenCalledWith(
                orderId,
                expect.objectContaining({ deliveries: [expect.objectContaining(delivery('56', firstArrival))] }),
            ),
        );
    });

    it('preserves a saved past delivery date when updating a draft', async () => {
        saved.requestedDeliveryDate = '2026-10-14';
        persistPlan({ deliveries: [delivery('56', '2026-10-30')] }, false);
        const user = userEvent.setup();
        renderFlow();
        await user.type(await screen.findByRole('textbox', { name: 'Shipment notes' }), 'Call on arrival');
        await user.click(screen.getByRole('button', { name: 'Save draft' }));
        await waitFor(() =>
            expect(saveDeliveryPlanDraft).toHaveBeenCalledWith(
                orderId,
                expect.objectContaining({
                    deliveries: [
                        expect.objectContaining({ plannedDeliveryDate: '2026-10-30', notes: 'Call on arrival' }),
                    ],
                }),
            ),
        );
    });

    it('fills only valid empty quantities and keeps the saved arrival and other allocations', async () => {
        const other = { ...acceptedLine, id: 5502, lineNumber: 11, description: 'Adhesive B' };
        saved.lines = [{ ...acceptedLine }, other];
        persistPlan(
            {
                splitReason,
                deliveries: [
                    {
                        ...delivery('31', firstArrival),
                        items: [allocation('31'), { purchaseOrderItemId: other.id, quantity: '32' }],
                    },
                    { ...delivery('24', secondArrival), items: [{ purchaseOrderItemId: other.id, quantity: '16' }] },
                ],
            },
            false,
        );
        const user = userEvent.setup();
        renderFlow();
        await screen.findByRole('textbox', { name: allocationName(1) });
        await selectShipment(user, 2);
        expect(screen.queryByRole('button', { name: 'Use next working day' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Assign remaining' })).not.toBeInTheDocument();

        await enterQuantity(user, 1, '32');
        await selectShipment(user, 2);
        await user.click(screen.getByRole('button', { name: 'Assign remaining' }));
        expect(allocationInput(2)).toHaveValue('24');
        await user.click(screen.getByRole('button', { name: 'Save draft' }));
        await waitFor(() => expect(saveDeliveryPlanDraft).toHaveBeenCalledOnce());
        expect(vi.mocked(saveDeliveryPlanDraft).mock.calls[0][1].deliveries[1]).toEqual(
            expect.objectContaining({
                plannedDeliveryDate: secondArrival,
                items: [allocation('24'), { purchaseOrderItemId: other.id, quantity: '16' }],
            }),
        );
    });

    it('keeps a stale edit visible and warns before leaving the unsaved planner', async () => {
        persistPlan({ splitReason, deliveries: [delivery('32', firstArrival), delivery('24', secondArrival)] }, false);
        vi.mocked(saveDeliveryPlanDraft).mockRejectedValueOnce(
            new ApiError({
                kind: ApiErrorKind.Http,
                service: 'po-automation',
                status: 409,
                code: 'delivery_plans.stale_revision',
                detail: 'Reload the delivery plan before saving another change.',
            }),
        );
        const user = userEvent.setup();
        const router = renderFlow();
        await screen.findByRole('textbox', { name: 'Split reason' });
        await enterQuantity(user, 1, '24');
        persistPlan({ splitReason, deliveries: [delivery('40', firstArrival), delivery('16', secondArrival)] }, false);
        await user.click(screen.getByRole('button', { name: 'Save draft' }));
        expect(await screen.findByRole('button', { name: 'Reload saved plan' })).toBeVisible();
        expect(allocationInput(1)).toHaveValue('24');
        expect(vi.mocked(saveDeliveryPlanDraft).mock.calls[0][1].revision).toBe(1);
        await user.click(screen.getByRole('button', { name: 'Close delivery planner' }));
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByRole('button', { name: /discard and leave/i })).toBeVisible();
        expect(router.state.location.pathname).toBe(orderPath);
        expect(router.state.location.search).toBe(plannerSearch);
        await user.click(within(dialog).getByRole('button', { name: /keep editing|stay|continue editing/i }));
        const localAllocation = allocationInput(1);
        expect(localAllocation).toHaveValue('24');
        await user.click(screen.getByRole('button', { name: 'Reload saved plan' }));
        expect(localAllocation).toHaveValue('24');
        await user.click(await screen.findByRole('button', { name: 'Reload and discard edits' }));
        await waitFor(() => expect(allocationInput(1)).toHaveValue('40'));
    });

    it('makes a pristine cached draft read-only when reopening finds a newer confirmed plan', async () => {
        const cachedDraft = persistPlan(
            { splitReason, deliveries: [delivery('32', firstArrival), delivery('24', secondArrival)] },
            false,
        );
        const confirmed = persistPlan({ deliveries: [delivery('56', firstArrival)] }, true);
        let resolveRead!: (result: DeliveryPlanningDetails) => void;
        vi.mocked(getDeliveryPlanning).mockReturnValueOnce(
            new Promise((resolve) => {
                resolveRead = resolve;
            }),
        );
        renderFlow(plannerPath, 0, cachedDraft);
        expect(await screen.findByRole('textbox', { name: allocationName(1) })).toHaveValue('32');

        await act(async () => resolveRead(confirmed));
        await waitFor(() => expect(screen.queryByRole('button', { name: 'Confirm plan' })).not.toBeInTheDocument());
        expect(screen.queryByRole('textbox', { name: allocationName(1) })).not.toBeInTheDocument();
        expect(within(screen.getByRole('list', { name: 'Line allocations' })).getByText('56 EA')).toBeVisible();
    });

    it('shows the product thumbnail on each allocation row, or a placeholder without one', async () => {
        const hash = 'b'.repeat(32);
        const other = { ...acceptedLine, id: 5502, lineNumber: 11, description: 'Adhesive B' };
        saved.lines = [{ ...acceptedLine, productImageUrl: `/api/v1/products/5/image?v=${hash}.png` }, other];
        renderFlow();
        const rows = within(await screen.findByRole('list', { name: 'Line allocations' })).getAllByRole('listitem');

        expect(rows[0].querySelector('img')?.getAttribute('src')).toContain(`/products/5/image?v=${hash}.png`);
        expect(rows[1].querySelector('img')).toBeNull();
        expect(rows[1].querySelector('.po-product-image svg')).not.toBeNull();
    });

    it('identifies a missing packing rule without offering to edit the accepted PO', async () => {
        saved.lines = [{ ...acceptedLine, planningUom: null, shipperSizeSnapshot: null, packingPolicy: null }];
        const user = userEvent.setup();
        renderFlow();
        await user.click(await screen.findByRole('button', { name: 'Confirm plan' }));
        expect(confirmDeliveryPlan).not.toHaveBeenCalled();
        expect(screen.getByText('This item has no packing rule saved on the accepted PO.')).toBeVisible();
        expect(screen.queryByRole('heading', { name: 'Packing details' })).not.toBeInTheDocument();
        expect(screen.queryByRole('textbox', { name: 'Planning unit' })).not.toBeInTheDocument();
    });

    it('opens legacy planner links in the order and guards switching from the planner to the original PDF', async () => {
        const user = userEvent.setup();
        const router = renderFlow(`${orderPath}/delivery-plan`);
        const quantity = await screen.findByRole('textbox', { name: allocationName(1) });
        expect(router.state.location.pathname).toBe(orderPath);
        expect(router.state.location.search).toBe(plannerSearch);
        await user.clear(quantity);
        await user.type(quantity, '48');
        const original = await screen.findByRole('button', { name: 'Original PO.pdf' });
        await user.click(original);
        let dialog = await screen.findByRole('dialog');
        await user.click(within(dialog).getByRole('button', { name: /keep editing|stay|continue editing/i }));
        expect(router.state.location.search).toBe(plannerSearch);
        expect(quantity).toHaveValue('48');
        await user.click(original);
        dialog = await screen.findByRole('dialog');
        await user.click(within(dialog).getByRole('button', { name: /discard and leave/i }));
        expect(await screen.findByRole('region', { name: 'Original Document' })).toBeVisible();
        expect(screen.queryByRole('region', { name: 'Delivery planning' })).not.toBeInTheDocument();
        expect(router.state.location.pathname).toBe(orderPath);
        expect(router.state.location.search).toBe('?panel=source-pdf');
        expect(saveDeliveryPlanDraft).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Close document preview' }));
        expect(router.state.location.search).toBe('');
        expect(screen.getByRole('button', { name: 'Original PO.pdf' })).toHaveFocus();
        await user.click(screen.getByRole('button', { name: 'Plan deliveries' }));
        expect(await screen.findByRole('textbox', { name: allocationName(1) })).toHaveValue('56');
    });
});
