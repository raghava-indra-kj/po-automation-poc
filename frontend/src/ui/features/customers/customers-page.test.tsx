import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, ApiErrorKind } from '@/infra/api/api-error';
import type {
    CustomerDetails,
    CustomerInput,
    CustomerList,
    CustomersQuery,
} from '@/infra/api/po-automation/contracts/customers';
import {
    createCustomer,
    deleteCustomer,
    getCustomer,
    listCustomerMaster,
    updateCustomer,
} from '@/infra/api/po-automation/customer-master';
import translations from '../../../../public/locales/en/common.json';
import CustomersPage from './pages/customers-page';

vi.mock('@/infra/api/po-automation/customer-master', () => ({
    listCustomerMaster: vi.fn(),
    getCustomer: vi.fn(),
    createCustomer: vi.fn(),
    updateCustomer: vi.fn(),
    deleteCustomer: vi.fn(),
}));

const testI18n = i18next.createInstance();

beforeAll(async () => {
    await testI18n.init({
        lng: 'en',
        fallbackLng: 'en',
        defaultNS: 'common',
        resources: { en: { common: translations } },
        interpolation: { escapeValue: false },
    });
});

const stamp = '2026-10-30T10:00:00Z';
let customers: CustomerDetails[];
let nextId: number;

function customer(id: number, changes: Partial<CustomerDetails> = {}): CustomerDetails {
    return {
        id,
        name: `Customer ${id}`,
        gstin: null,
        contactEmail: null,
        addresses: [],
        createdAt: stamp,
        updatedAt: stamp,
        ...changes,
    };
}

function saved(id: number, input: CustomerInput): CustomerDetails {
    return customer(id, {
        ...input,
        addresses: input.addresses.map((address, index) => ({ ...address, id: address.id ?? 100 + index })),
    });
}

function listPage(query: CustomersQuery = {}): CustomerList {
    const search = query.search?.toLowerCase();
    const matching = customers.filter((item) => !search || item.name.toLowerCase().includes(search));
    return {
        items: matching.map(({ addresses, createdAt: _created, ...summary }) => ({
            ...summary,
            addressCount: addresses.length,
        })),
        page: 1,
        pageSize: 20,
        total: matching.length,
        totalPages: matching.length ? 1 : 0,
    };
}

function renderPage() {
    const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
    });
    return render(
        <I18nextProvider i18n={testI18n}>
            <QueryClientProvider client={queryClient}>
                <MemoryRouter initialEntries={['/customers']}>
                    <Routes>
                        <Route path="/customers" element={<CustomersPage />} />
                    </Routes>
                </MemoryRouter>
            </QueryClientProvider>
        </I18nextProvider>,
    );
}

/** Pastes a whole value at once; typing every character makes form tests slow. */
async function fill(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, name: string, value: string) {
    await user.click(within(dialog).getByRole('textbox', { name }));
    await user.paste(value);
}

beforeEach(() => {
    vi.resetAllMocks();
    customers = [
        customer(1, {
            name: 'Velvet Roots',
            gstin: '27AABCV1234Z1Z5',
            contactEmail: 'orders@velvet.example',
            addresses: [
                {
                    id: 11,
                    name: 'Warehouse Two',
                    address: 'Peenya',
                    city: 'Bengaluru',
                    region: 'Karnataka',
                    postalCode: '560058',
                    isDefault: true,
                },
            ],
        }),
        customer(2, { name: 'Demo Salons' }),
    ];
    nextId = 3;
    vi.mocked(listCustomerMaster).mockImplementation(async (query) => listPage(query));
    vi.mocked(getCustomer).mockImplementation(async (id) => customers.find((item) => item.id === id)!);
    vi.mocked(createCustomer).mockImplementation(async (input) => {
        const created = saved(nextId++, input);
        customers.push(created);
        return created;
    });
    vi.mocked(updateCustomer).mockImplementation(async (id, input) => {
        const updated = saved(id, input);
        customers = customers.map((item) => (item.id === id ? updated : item));
        return updated;
    });
    vi.mocked(deleteCustomer).mockImplementation(async (id) => {
        customers = customers.filter((item) => item.id !== id);
    });
});

describe('CustomersPage', () => {
    it('lists customers with GSTIN, email and address count', async () => {
        renderPage();
        const row = (await screen.findByText('Velvet Roots')).closest('tr')!;
        expect(within(row).getByText('27AABCV1234Z1Z5')).toBeInTheDocument();
        expect(within(row).getByText('orders@velvet.example')).toBeInTheDocument();
        expect(within(row).getByText('1')).toBeInTheDocument();
        expect(screen.getByText('1–2 of 2 customers')).toBeInTheDocument();
    });

    it('creates a customer with a default delivery address', async () => {
        const user = userEvent.setup();
        renderPage();
        await screen.findByText('Velvet Roots');

        await user.click(screen.getByRole('button', { name: 'New Customer' }));
        const dialog = await screen.findByRole('dialog', { name: 'New Customer' });
        await fill(user, dialog, 'Customer name', 'Kaveri Precision');
        await fill(user, dialog, 'Contact email', 'PO@Kaveri.Example');
        await user.click(within(dialog).getByRole('button', { name: 'Add Address' }));
        // A single address is the default without a choice to make.
        expect(within(dialog).queryByRole('radio', { name: 'Default' })).not.toBeInTheDocument();
        // Only the location name and the full address as printed on POs are entered.
        for (const removed of ['Address 1 city', 'Address 1 state', 'Address 1 PIN code']) {
            expect(within(dialog).queryByRole('textbox', { name: removed })).not.toBeInTheDocument();
        }
        expect(within(dialog).getByText('Full address as it appears on purchase orders')).toBeInTheDocument();
        await fill(user, dialog, 'Address 1 location name', 'Main plant');
        await fill(user, dialog, 'Address 1', 'Plot 7, Hosur Road, Bengaluru 560068');
        await user.click(within(dialog).getByRole('button', { name: 'Create Customer' }));

        expect(await screen.findByText('Customer Kaveri Precision created.')).toBeInTheDocument();
        expect(createCustomer).toHaveBeenCalledWith({
            name: 'Kaveri Precision',
            gstin: null,
            contactEmail: 'po@kaveri.example',
            addresses: [
                {
                    name: 'Main plant',
                    address: 'Plot 7, Hosur Road, Bengaluru 560068',
                    city: null,
                    region: null,
                    postalCode: null,
                    isDefault: true,
                },
            ],
        });
    });

    it('offers the default choice once a second address is added', async () => {
        const user = userEvent.setup();
        renderPage();
        await screen.findByText('Velvet Roots');

        await user.click(screen.getByRole('button', { name: 'New Customer' }));
        const dialog = await screen.findByRole('dialog', { name: 'New Customer' });
        await user.click(within(dialog).getByRole('button', { name: 'Add Address' }));
        await user.click(within(dialog).getByRole('button', { name: 'Add Address' }));

        const choices = within(dialog).getAllByRole('radio', { name: 'Default' });
        expect(choices).toHaveLength(2);
        expect(choices[0]).toBeChecked();
        await user.click(choices[1]);
        expect(choices[1]).toBeChecked();
        expect(choices[0]).not.toBeChecked();

        await user.click(within(dialog).getByRole('button', { name: 'Remove address 1' }));
        expect(within(dialog).queryByRole('radio', { name: 'Default' })).not.toBeInTheDocument();
        expect(within(dialog).getByRole('textbox', { name: 'Address 1' })).toBeInTheDocument();
    });

    it('keeps existing address ids when editing and shows a duplicate GSTIN on its field', async () => {
        const user = userEvent.setup();
        vi.mocked(updateCustomer).mockRejectedValueOnce(
            new ApiError({
                kind: ApiErrorKind.Http,
                service: 'po-automation',
                status: 409,
                code: 'customers.duplicate_gstin',
                detail: 'A customer with this GSTIN already exists.',
            }),
        );
        renderPage();
        await screen.findByText('Velvet Roots');

        await user.click(screen.getByRole('button', { name: 'Edit Velvet Roots' }));
        const dialog = await screen.findByRole('dialog', { name: 'Edit Customer' });
        expect(await within(dialog).findByRole('textbox', { name: 'Address 1' })).toHaveValue('Peenya');
        await user.click(within(dialog).getByRole('button', { name: 'Save Changes' }));
        expect(await within(dialog).findByText('A customer with this GSTIN already exists.')).toBeInTheDocument();

        await user.click(within(dialog).getByRole('button', { name: 'Save Changes' }));
        expect(await screen.findByText('Customer Velvet Roots saved.')).toBeInTheDocument();
        // City, state and PIN are no longer edited, but values saved earlier are kept.
        expect(vi.mocked(updateCustomer).mock.calls[1][1].addresses[0]).toMatchObject({
            id: 11,
            city: 'Bengaluru',
            region: 'Karnataka',
            postalCode: '560058',
            isDefault: true,
        });
    });

    it('deletes a customer after confirmation', async () => {
        const user = userEvent.setup();
        renderPage();
        await screen.findByText('Demo Salons');

        await user.click(screen.getByRole('button', { name: 'Delete Demo Salons' }));
        const dialog = await screen.findByRole('dialog', { name: 'Delete Customer' });
        await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

        expect(await screen.findByText('Customer Demo Salons deleted.')).toBeInTheDocument();
        expect(vi.mocked(deleteCustomer).mock.calls[0][0]).toBe(2);
        await waitFor(() => expect(screen.queryByText('Demo Salons')).not.toBeInTheDocument());
    });
});
