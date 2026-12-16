import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, ApiErrorKind } from '@/infra/api/api-error';
import type {
    ProductDetails,
    ProductInput,
    ProductList,
    ProductsQuery,
} from '@/infra/api/po-automation/contracts/products';
import {
    createProduct,
    deleteProduct,
    getProduct,
    listProducts,
    updateProduct,
    saveProductWithImage,
    importProducts,
} from '@/infra/api/po-automation/products';
import translations from '../../../../public/locales/en/common.json';
import ProductsPage from './pages/products-page';

vi.mock('@/infra/api/po-automation/products', () => ({
    listProducts: vi.fn(),
    getProduct: vi.fn(),
    createProduct: vi.fn(),
    updateProduct: vi.fn(),
    deleteProduct: vi.fn(),
    saveProductWithImage: vi.fn(),
    importProducts: vi.fn(),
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
let products: ProductDetails[];
let nextId: number;

function product(id: number, overrides: Partial<ProductDetails> = {}): ProductDetails {
    return {
        id,
        sku: `DEMO-${id}`,
        name: `Product ${id}`,
        uom: 'Bottle',
        shipperSize: 24,
        listPrice: '850.0000',
        taxRate: '18.00',
        updatedAt: stamp,
        createdAt: stamp,
        discountSlabs: [],
        unitConversions: [],
        ...overrides,
    };
}

function saved(id: number, input: ProductInput): ProductDetails {
    return product(id, {
        ...input,
        discountSlabs: input.discountSlabs.map((slab, index) => ({ id: index + 1, ...slab })),
        unitConversions: input.unitConversions ?? [],
    });
}

function listPage(query: ProductsQuery = {}): ProductList {
    const search = query.search?.toLowerCase();
    const matching = products.filter(
        (item) => !search || item.sku.toLowerCase().includes(search) || item.name.toLowerCase().includes(search),
    );
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    return {
        items: matching
            .slice((page - 1) * pageSize, page * pageSize)
            .map(({ discountSlabs: _slabs, unitConversions: _rules, createdAt: _created, ...summary }) => summary),
        page,
        pageSize,
        total: matching.length,
        totalPages: Math.ceil(matching.length / pageSize),
    };
}

/** Pastes a whole value at once; typing every character makes the long form tests slow. */
async function fill(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, name: string, value: string) {
    await user.click(within(dialog).getByRole('textbox', { name }));
    await user.paste(value);
}

function LocationProbe() {
    const { search } = useLocation();
    return <output data-testid="products-location">{search}</output>;
}

function renderPage(path = '/products') {
    const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
    });
    return render(
        <I18nextProvider i18n={testI18n}>
            <QueryClientProvider client={queryClient}>
                <MemoryRouter initialEntries={[path]}>
                    <Routes>
                        <Route
                            path="/products"
                            element={
                                <>
                                    <ProductsPage />
                                    <LocationProbe />
                                </>
                            }
                        />
                    </Routes>
                </MemoryRouter>
            </QueryClientProvider>
        </I18nextProvider>,
    );
}

beforeEach(() => {
    vi.resetAllMocks();
    products = [
        product(1, { sku: 'DEMO-L243-050', name: 'Office 243 paper glue' }),
        product(2, { sku: 'DEMO-L638-050', name: 'Office 638 correction fluid', shipperSize: 12 }),
    ];
    nextId = 3;
    vi.mocked(listProducts).mockImplementation(async (query) => listPage(query));
    vi.mocked(getProduct).mockImplementation(async (id) => {
        const found = products.find((item) => item.id === id);
        if (!found) throw new Error('not found');
        return found;
    });
    vi.mocked(createProduct).mockImplementation(async (input) => {
        const created = saved(nextId++, input);
        products.push(created);
        return created;
    });
    vi.mocked(updateProduct).mockImplementation(async (id, input) => {
        const updated = saved(id, input);
        products = products.map((item) => (item.id === id ? updated : item));
        return updated;
    });
    vi.mocked(deleteProduct).mockImplementation(async (id) => {
        products = products.filter((item) => item.id !== id);
    });
});

describe('ProductsPage', () => {
    it('fills an editable JSON preview from the bundled demo catalog and imports only on submission', async () => {
        vi.mocked(importProducts).mockResolvedValueOnce({ imported: 10 });
        const user = userEvent.setup();
        renderPage();
        await user.click(screen.getByRole('button', { name: 'Import Products' }));
        const dialog = await screen.findByRole('dialog', { name: 'Import Products' });
        await user.click(within(dialog).getByRole('button', { name: 'Use demo products' }));
        const editor = within(dialog).getByRole('textbox', { name: 'Products JSON' });
        const catalog = JSON.parse((editor as HTMLTextAreaElement).value);
        expect(catalog.products).toHaveLength(10);
        expect(catalog.products[0].sku).toBe('OFF-PAPER-A4');
        expect(catalog.products[0].imageUrl).toMatch(/^https:\/\/ik.imagekit.io\//);
        expect(importProducts).not.toHaveBeenCalled();
        catalog.products[0].name = 'Edited demo product';
        fireEvent.change(editor, { target: { value: JSON.stringify(catalog) } });
        await user.click(within(dialog).getByRole('button', { name: 'Import Products' }));
        expect(await screen.findByText('10 products imported.')).toBeInTheDocument();
        const file = vi.mocked(importProducts).mock.calls[0][0];
        const submitted = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error);
            reader.readAsText(file);
        });
        expect(JSON.parse(submitted)).toEqual(catalog);
    });

    it('keeps pasted JSON available after server validation errors and allows correction and retry', async () => {
        vi.mocked(importProducts).mockRejectedValueOnce(
            new ApiError({
                kind: ApiErrorKind.Http,
                service: 'po-automation',
                status: 422,
                detail: 'Nothing was imported. Product 1 (unitPrice): Value is too small.',
            }),
        );
        vi.mocked(importProducts).mockResolvedValueOnce({ imported: 1 });
        const user = userEvent.setup();
        renderPage();
        await user.click(screen.getByRole('button', { name: 'Import Products' }));
        const dialog = await screen.findByRole('dialog', { name: 'Import Products' });
        await user.click(within(dialog).getByRole('button', { name: 'Paste JSON' }));
        const editor = within(dialog).getByRole('textbox', { name: 'Products JSON' });
        const submit = within(dialog).getByRole('button', { name: 'Import Products' });
        expect(submit).toBeDisabled();
        fireEvent.change(editor, { target: { value: '{"products":[{"sku":"TEST","unitPrice":-1}]}' } });
        await user.click(submit);
        expect(await within(dialog).findByRole('alert')).toHaveTextContent('Product 1 (unitPrice)');
        expect(editor).toHaveValue('{"products":[{"sku":"TEST","unitPrice":-1}]}');
        fireEvent.change(editor, { target: { value: '{"products":[{"sku":"TEST","unitPrice":1}]}' } });
        expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
        await user.click(submit);
        expect(await screen.findByText('1 product imported.')).toBeInTheDocument();
    });

    it('rejects malformed pasted JSON without sending an import', async () => {
        const user = userEvent.setup();
        renderPage();
        await user.click(screen.getByRole('button', { name: 'Import Products' }));
        const dialog = await screen.findByRole('dialog', { name: 'Import Products' });
        await user.click(within(dialog).getByRole('button', { name: 'Paste JSON' }));
        const editor = within(dialog).getByRole('textbox', { name: 'Products JSON' });
        fireEvent.change(editor, { target: { value: '{"products":[' } });
        await user.click(within(dialog).getByRole('button', { name: 'Import Products' }));
        expect(within(dialog).getByRole('alert')).toHaveTextContent('This JSON is not valid.');
        expect(editor).toHaveValue('{"products":[');
        expect(importProducts).not.toHaveBeenCalled();
    });

    it('limits pasted JSON by UTF-8 bytes before sending an import', async () => {
        const user = userEvent.setup();
        renderPage();
        await user.click(screen.getByRole('button', { name: 'Import Products' }));
        const dialog = await screen.findByRole('dialog', { name: 'Import Products' });
        await user.click(within(dialog).getByRole('button', { name: 'Paste JSON' }));
        fireEvent.change(within(dialog).getByRole('textbox', { name: 'Products JSON' }), {
            target: { value: JSON.stringify({ products: ['🙂'.repeat((5 * 1024 * 1024) / 4 + 1)] }) },
        });
        await user.click(within(dialog).getByRole('button', { name: 'Import Products' }));
        expect(within(dialog).getByRole('alert')).toHaveTextContent('Keep the JSON content within 5 MB.');
        expect(importProducts).not.toHaveBeenCalled();
    });

    it('uses the selected input method and preserves a file when switching back', async () => {
        const user = userEvent.setup();
        renderPage();
        await user.click(screen.getByRole('button', { name: 'Import Products' }));
        const dialog = await screen.findByRole('dialog', { name: 'Import Products' });
        await user.upload(
            within(dialog).getByLabelText('Products JSON file'),
            new File(['{}'], 'custom.json', { type: 'application/json' }),
        );
        await user.click(within(dialog).getByRole('button', { name: 'Paste JSON' }));
        expect(within(dialog).getByRole('button', { name: 'Import Products' })).toBeDisabled();
        await user.click(within(dialog).getByRole('button', { name: 'Upload file' }));
        expect(within(dialog).getByText('custom.json')).toBeVisible();
        expect(within(dialog).getByRole('button', { name: 'Import Products' })).toBeEnabled();
        expect(importProducts).not.toHaveBeenCalled();
    });

    it('accepts a dropped JSON file and lets the user remove it before importing', async () => {
        const user = userEvent.setup();
        renderPage();
        await user.click(screen.getByRole('button', { name: 'Import Products' }));
        const dialog = await screen.findByRole('dialog', { name: 'Import Products' });
        const dropzone = within(dialog).getByText('Drag and drop your product file').closest('.po-upload-dropzone')!;
        const file = new File(['{"products":[]}'], 'office-products.json', { type: 'application/json' });
        fireEvent.drop(dropzone, { dataTransfer: { files: [file] } });
        expect(within(dialog).getByText(file.name)).toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: 'Import Products' })).toBeEnabled();
        await user.click(within(dialog).getByRole('button', { name: 'Remove selected file' }));
        expect(within(dialog).queryByText(file.name)).not.toBeInTheDocument();
        expect(within(dialog).getByText('Drag and drop your product file')).toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: 'Import Products' })).toBeDisabled();
        expect(importProducts).not.toHaveBeenCalled();
    });

    it('rejects non-JSON files dropped into the import area', async () => {
        renderPage();
        const user = userEvent.setup();
        await user.click(screen.getByRole('button', { name: 'Import Products' }));
        const dialog = await screen.findByRole('dialog', { name: 'Import Products' });
        const dropzone = within(dialog).getByText('Drag and drop your product file').closest('.po-upload-dropzone')!;
        fireEvent.drop(dropzone, {
            dataTransfer: { files: [new File(['pdf'], 'order.pdf', { type: 'application/pdf' })] },
        });
        expect(within(dialog).getByRole('alert')).toHaveTextContent('Choose a .json file up to 5 MB.');
        expect(within(dialog).getByRole('button', { name: 'Import Products' })).toBeDisabled();
        expect(importProducts).not.toHaveBeenCalled();
    });

    it('imports a selected JSON file and refreshes the product list', async () => {
        vi.mocked(importProducts).mockImplementation(async () => {
            products.push(product(3, { sku: 'IMPORTED', imageUrl: 'https://ik.imagekit.io/example/paper.png' }));
            return { imported: 1 };
        });
        const user = userEvent.setup();
        renderPage();
        await user.click(screen.getByRole('button', { name: 'Import Products' }));
        const dialog = await screen.findByRole('dialog', { name: 'Import Products' });
        const button = within(dialog).getByRole('button', { name: 'Import Products' });
        expect(button).toBeDisabled();
        const file = new File(['{"products":[]}'], 'products.json', { type: 'application/json' });
        await user.upload(within(dialog).getByLabelText('Products JSON file'), file);
        await user.click(button);
        expect(importProducts).toHaveBeenCalledWith(file, expect.anything());
        expect(await screen.findByText('1 product imported.')).toBeInTheDocument();
        expect(await screen.findByText('IMPORTED')).toBeInTheDocument();
        const image = document.querySelector('img[src="https://ik.imagekit.io/example/paper.png"]');
        expect(image).toBeInTheDocument();
    });

    it('keeps the selected file on validation failure and allows retry', async () => {
        vi.mocked(importProducts).mockRejectedValueOnce(
            new ApiError({
                kind: ApiErrorKind.Http,
                service: 'po-automation',
                status: 422,
                detail: 'Nothing was imported. Product 2 (unitPrice): Value is too small.',
            }),
        );
        vi.mocked(importProducts).mockResolvedValueOnce({ imported: 10 });
        const user = userEvent.setup();
        renderPage();
        await user.click(screen.getByRole('button', { name: 'Import Products' }));
        const dialog = await screen.findByRole('dialog', { name: 'Import Products' });
        const file = new File(['{}'], 'products.json', { type: 'application/json' });
        await user.upload(within(dialog).getByLabelText('Products JSON file'), file);
        await user.click(within(dialog).getByRole('button', { name: 'Import Products' }));
        expect(await within(dialog).findByRole('alert')).toHaveTextContent('Product 2 (unitPrice)');
        expect(within(dialog).getByLabelText('Products JSON file')).toHaveProperty(
            'files',
            expect.objectContaining({ 0: file }),
        );
        await user.click(within(dialog).getByRole('button', { name: 'Import Products' }));
        expect(await screen.findByText('10 products imported.')).toBeInTheDocument();
    });

    it('rejects oversized JSON files and cancels without importing', async () => {
        const user = userEvent.setup();
        renderPage();
        await user.click(screen.getByRole('button', { name: 'Import Products' }));
        const dialog = await screen.findByRole('dialog', { name: 'Import Products' });
        await user.upload(
            within(dialog).getByLabelText('Products JSON file'),
            new File([' '.repeat(5 * 1024 * 1024 + 1)], 'large.json', { type: 'application/json' }),
        );
        expect(await within(dialog).findByRole('alert')).toHaveTextContent('Choose a .json file up to 5 MB.');
        expect(within(dialog).getByRole('button', { name: 'Import Products' })).toBeDisabled();
        await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
        expect(importProducts).not.toHaveBeenCalled();
    });

    it('previews an upload, retains it after a failed save, and replaces it on save', async () => {
        const user = userEvent.setup();
        const createUrl = vi.fn(() => 'blob:product-preview');
        const revokeUrl = vi.fn();
        vi.stubGlobal(
            'URL',
            class extends URL {
                static createObjectURL = createUrl;
                static revokeObjectURL = revokeUrl;
            },
        );
        vi.mocked(saveProductWithImage)
            .mockRejectedValueOnce(new Error('Upload failed'))
            .mockResolvedValueOnce({
                ...products[0],
                imageUrl: '/api/v1/products/1/image?v=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png',
            });
        renderPage();
        await user.click(await screen.findByRole('button', { name: 'Edit DEMO-L243-050' }));
        const dialog = await screen.findByRole('dialog', { name: 'Edit Product' });
        const file = new File(['image bytes'], 'product.png', { type: 'image/png' });
        await user.upload(within(dialog).getByLabelText('Upload image'), file);
        expect(await within(dialog).findByRole('button', { name: 'Replace image' })).toBeVisible();
        expect(createUrl).toHaveBeenCalledWith(file);
        await user.click(within(dialog).getByRole('button', { name: 'Save Changes' }));
        expect(await within(dialog).findByText('The product could not be saved. Try again.')).toBeVisible();
        await user.click(within(dialog).getByRole('button', { name: 'Save Changes' }));
        await waitFor(() => expect(saveProductWithImage).toHaveBeenCalledTimes(2));
        expect(vi.mocked(saveProductWithImage).mock.calls[1][2]).toBe(file);
        expect(updateProduct).not.toHaveBeenCalled();
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(revokeUrl).toHaveBeenCalledWith('blob:product-preview');
        vi.unstubAllGlobals();
    });

    it('lists products with their unit, shipper size and list price', async () => {
        renderPage();
        const row = (await screen.findByText('DEMO-L243-050')).closest('tr')!;
        expect(within(row).getByText('Office 243 paper glue')).toBeInTheDocument();
        expect(within(row).getByText('Bottle')).toBeInTheDocument();
        expect(within(row).getByText('24')).toBeInTheDocument();
        expect(within(row).getByText('₹850')).toBeInTheDocument();
        expect(screen.getByText('1–2 of 2 products')).toBeInTheDocument();
    });

    it('searches on the server and keeps the search in the URL', async () => {
        const user = userEvent.setup();
        renderPage();
        await screen.findByText('DEMO-L638-050');

        await user.type(screen.getByRole('searchbox', { name: 'Search products' }), 'l638');

        await waitFor(() => expect(screen.getByTestId('products-location')).toHaveTextContent('?search=l638'));
        await waitFor(() => expect(screen.queryByText('DEMO-L243-050')).not.toBeInTheDocument());
        expect(listProducts).toHaveBeenLastCalledWith({ page: 1, pageSize: 20, search: 'l638' });
    });

    it('shows an empty state when nothing matches', async () => {
        renderPage('/products?search=nothing');
        expect(await screen.findByText('No Matching Products')).toBeInTheDocument();
    });

    it('creates a product with a discount slab', async () => {
        const user = userEvent.setup();
        renderPage();
        await screen.findByText('DEMO-L243-050');

        await user.click(screen.getByRole('button', { name: 'New Product' }));
        const dialog = await screen.findByRole('dialog', { name: 'New Product' });
        await fill(user, dialog, 'SKU', 'DEMO-L518-050');
        await fill(user, dialog, 'Product name', 'Office 518 ink refill');
        await fill(user, dialog, 'Unit of measure', 'Pack');
        await fill(user, dialog, 'Units per shipper', '24');
        await fill(user, dialog, 'Unit Price', '1100');
        await fill(user, dialog, 'Tax rate (%)', '18');

        // Slab ordering and "and above" slabs are covered by the product-form validation tests.
        await user.click(within(dialog).getByRole('button', { name: 'Add Slab' }));
        // Column headings are shown once; each slab field keeps its own accessible name.
        for (const heading of ['From quantity', 'To quantity', 'Discount (%)']) {
            expect(within(dialog).getByText(heading)).toBeInTheDocument();
        }
        await fill(user, dialog, 'Slab 1 from quantity', '48');
        await fill(user, dialog, 'Slab 1 to quantity', '95');
        await fill(user, dialog, 'Slab 1 discount %', '5');

        await user.click(within(dialog).getByRole('button', { name: 'Create Product' }));

        expect(await screen.findByText('Product DEMO-L518-050 created.')).toBeInTheDocument();
        expect(createProduct).toHaveBeenCalledWith({
            sku: 'DEMO-L518-050',
            name: 'Office 518 ink refill',
            uom: 'Pack',
            shipperSize: 24,
            listPrice: '1100',
            taxRate: '18',
            discountSlabs: [{ minQuantity: '48', maxQuantity: '94.999', discountPct: '5' }],
            unitConversions: [],
        });
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New Product' })).not.toBeInTheDocument());
        expect(await screen.findByText('DEMO-L518-050')).toBeInTheDocument();
    });

    it('shows field errors and does not save an invalid product', async () => {
        const user = userEvent.setup();
        renderPage();
        await screen.findByText('DEMO-L243-050');

        await user.click(screen.getByRole('button', { name: 'New Product' }));
        const dialog = await screen.findByRole('dialog', { name: 'New Product' });
        await fill(user, dialog, 'Units per shipper', '0');
        await user.click(within(dialog).getByRole('button', { name: 'Add Slab' }));
        await fill(user, dialog, 'Slab 1 from quantity', '10');
        await fill(user, dialog, 'Slab 1 to quantity', '5');
        await fill(user, dialog, 'Slab 1 discount %', '120');
        await user.click(within(dialog).getByRole('button', { name: 'Create Product' }));

        expect(within(dialog).getAllByText('This field is required.')).toHaveLength(3);
        expect(within(dialog).getByText('Enter a whole number of 1 or more.')).toBeInTheDocument();
        expect(within(dialog).getByText('Enter a price of 0 or more with up to 4 decimal places.')).toBeInTheDocument();
        expect(within(dialog).getByText('Must be greater than the from quantity.')).toBeInTheDocument();
        expect(
            within(dialog).getByText('Enter a percentage from 0 to 100 with up to 2 decimal places.'),
        ).toBeInTheDocument();
        expect(createProduct).not.toHaveBeenCalled();

        // Errors update as the user corrects a field after the first save attempt.
        await user.clear(within(dialog).getByRole('textbox', { name: 'Slab 1 discount %' }));
        await fill(user, dialog, 'Slab 1 discount %', '10');
        expect(
            within(dialog).queryByText('Enter a percentage from 0 to 100 with up to 2 decimal places.'),
        ).not.toBeInTheDocument();
    });

    it('shows a duplicate SKU reported by the server on the SKU field', async () => {
        const user = userEvent.setup();
        vi.mocked(createProduct).mockRejectedValueOnce(
            new ApiError({
                kind: ApiErrorKind.Http,
                service: 'po-automation',
                status: 409,
                code: 'products.duplicate_sku',
                title: 'Duplicate SKU',
                detail: 'A product with this SKU already exists.',
            }),
        );
        renderPage();
        await screen.findByText('DEMO-L243-050');

        await user.click(screen.getByRole('button', { name: 'New Product' }));
        const dialog = await screen.findByRole('dialog', { name: 'New Product' });
        await fill(user, dialog, 'SKU', 'demo-l243-050');
        await fill(user, dialog, 'Product name', 'Copy');
        await fill(user, dialog, 'Unit of measure', 'Bottle');
        await fill(user, dialog, 'Units per shipper', '24');
        await fill(user, dialog, 'Unit Price', '850');
        await fill(user, dialog, 'Tax rate (%)', '18');
        await user.click(within(dialog).getByRole('button', { name: 'Create Product' }));

        expect(await within(dialog).findByText('A product with this SKU already exists.')).toBeInTheDocument();
        expect(within(dialog).getByRole('textbox', { name: 'SKU' })).toHaveAttribute('aria-invalid', 'true');
    });

    it('edits a product, starting from its saved values and slabs', async () => {
        const user = userEvent.setup();
        products[0] = {
            ...products[0],
            discountSlabs: [{ id: 9, minQuantity: '96.000', maxQuantity: null, discountPct: '10.00' }],
        };
        renderPage();
        await screen.findByText('DEMO-L243-050');

        await user.click(screen.getByRole('button', { name: 'Edit DEMO-L243-050' }));
        const dialog = await screen.findByRole('dialog', { name: 'Edit Product' });
        const price = await within(dialog).findByRole('textbox', { name: 'Unit Price' });
        expect(price).toHaveValue('850');
        expect(within(dialog).getByRole('textbox', { name: 'Slab 1 from quantity' })).toHaveValue('96');
        expect(within(dialog).getByRole('textbox', { name: 'Slab 1 to quantity' })).toHaveValue('');

        await user.clear(price);
        await user.type(price, '900.5');
        await user.click(within(dialog).getByRole('button', { name: 'Remove slab 1' }));
        await user.click(within(dialog).getByRole('button', { name: 'Save Changes' }));

        expect(await screen.findByText('Product DEMO-L243-050 saved.')).toBeInTheDocument();
        expect(updateProduct).toHaveBeenCalledWith(1, {
            sku: 'DEMO-L243-050',
            name: 'Office 243 paper glue',
            uom: 'Bottle',
            shipperSize: 24,
            listPrice: '900.5',
            taxRate: '18',
            discountSlabs: [],
            unitConversions: [],
        });
    });

    it('opens product conversions from a review link and saves the edited rules', async () => {
        const user = userEvent.setup();
        products[0] = { ...products[0], uom: 'Tube', unitConversions: [{ alternateUnit: 'Nos', factor: '1.000000' }] };
        renderPage('/products?search=l638&edit=1');
        const dialog = await screen.findByRole('dialog', { name: 'Edit Product' });
        const conversions = await within(dialog).findByRole('region', { name: 'Unit conversions' });
        expect(within(conversions).getByRole('textbox', { name: 'Alternate unit' })).toHaveValue('Nos');
        expect(within(conversions).getByRole('textbox', { name: 'Tubes per alternate unit' })).toHaveValue('1');

        await user.click(within(conversions).getByRole('button', { name: 'Remove conversion 1' }));
        await user.click(within(conversions).getByRole('button', { name: 'Add conversion' }));
        await fill(user, conversions, 'Alternate unit', 'Carton');
        await fill(user, conversions, 'Tubes per alternate unit', '20');
        await user.click(within(dialog).getByRole('button', { name: 'Save Changes' }));

        expect(await screen.findByText('Product DEMO-L243-050 saved.')).toBeInTheDocument();
        expect(updateProduct).toHaveBeenCalledWith(
            1,
            expect.objectContaining({ unitConversions: [{ alternateUnit: 'Carton', factor: '20' }] }),
        );
        await waitFor(() => expect(screen.getByTestId('products-location')).toHaveTextContent(/^\?search=l638$/));
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit Product' })).not.toBeInTheDocument());
    });

    it('deletes a product after confirmation', async () => {
        const user = userEvent.setup();
        renderPage();
        await screen.findByText('DEMO-L638-050');

        await user.click(screen.getByRole('button', { name: 'Delete DEMO-L638-050' }));
        const dialog = await screen.findByRole('dialog', { name: 'Delete Product' });
        expect(within(dialog).getByText('Office 638 correction fluid')).toBeInTheDocument();
        expect(within(dialog).getByText('SKU DEMO-L638-050')).toBeInTheDocument();
        await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

        expect(await screen.findByText('Product DEMO-L638-050 deleted.')).toBeInTheDocument();
        expect(vi.mocked(deleteProduct).mock.calls[0][0]).toBe(2);
        await waitFor(() => expect(screen.queryByText('DEMO-L638-050')).not.toBeInTheDocument());
    });

    it('explains that a product used by a purchase order cannot be deleted', async () => {
        vi.mocked(deleteProduct).mockRejectedValueOnce(
            new ApiError({
                kind: ApiErrorKind.Http,
                service: 'po-automation',
                status: 409,
                code: 'products.in_use',
                detail: 'A product used by a purchase order cannot be deleted.',
            }),
        );
        const user = userEvent.setup();
        renderPage();
        await screen.findByText('DEMO-L638-050');

        await user.click(screen.getByRole('button', { name: 'Delete DEMO-L638-050' }));
        const dialog = await screen.findByRole('dialog', { name: 'Delete Product' });
        await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

        expect(await within(dialog).findByRole('alert')).toHaveTextContent(
            'A product used by a purchase order cannot be deleted.',
        );
        expect(screen.getAllByText('DEMO-L638-050').length).toBeGreaterThan(0);
    });
});
