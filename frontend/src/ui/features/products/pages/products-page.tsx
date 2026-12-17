import { useEffect, useState } from 'react';
import { Button } from '@heroui/react';
import { Download, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import type { ProductSummary } from '@/infra/api/po-automation/contracts/products';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { ErrorState } from '@/ui/components/error-state';
import { getSafeErrorMessage } from '@/ui/components/get-safe-error-message';
import { ListPage } from '@/ui/components/list/list-page';
import { ListSearch } from '@/ui/components/list/list-search';
import { QueryRefreshNotice } from '@/ui/components/query-refresh-notice';
import { ProductDeleteDialog } from '../components/product-delete-dialog';
import { ProductFormDialog, type ProductFormTarget } from '../components/product-form-dialog';
import { ProductsTable } from '../components/products-table';
import { ProductImportDialog } from '../components/product-import-dialog';
import { PRODUCTS_SEARCH_DELAY_MS, parseProductFilters, withProductFilters } from '../products-filters';
import { useDeleteProduct, useProductsList } from '../products-queries';
import '../products.css';

/** Product master maintenance: prices, shipper sizes and quantity discount slabs used to check PO lines. */
export default function ProductsPage() {
    const { t } = useTranslation(commonNamespace);
    const [searchParams, setSearchParams] = useSearchParams();
    const filters = parseProductFilters(searchParams);
    const [searchInput, setSearchInput] = useState(filters.search);
    const products = useProductsList(filters);
    const remove = useDeleteProduct();
    const [localFormTarget, setLocalFormTarget] = useState<ProductFormTarget | null>(null);
    const editParam = searchParams.get('edit');
    const editId = editParam && /^[1-9]\d*$/.test(editParam) ? Number(editParam) : null;
    const formTarget = localFormTarget ?? (editId !== null && Number.isSafeInteger(editId) ? { id: editId } : null);
    const [deleting, setDeleting] = useState<ProductSummary | null>(null);
    const [deleteError, setDeleteError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [importing, setImporting] = useState(false);

    useEffect(() => {
        setSearchInput(filters.search);
    }, [filters.search]);

    // Records may change while a bookmarked page is open; clamp to the last valid page.
    useEffect(() => {
        const result = products.data;
        if (result && filters.page > Math.max(1, result.totalPages)) {
            setSearchParams((params) => withProductFilters(params, { page: Math.max(1, result.totalPages) }), {
                replace: true,
            });
        }
    }, [products.data, filters.page, setSearchParams]);

    useEffect(() => {
        if (searchInput.trim() === filters.search) return;
        const handle = window.setTimeout(() => {
            setSearchParams((params) => withProductFilters(params, { search: searchInput }), { replace: true });
        }, PRODUCTS_SEARCH_DELAY_MS);
        return () => window.clearTimeout(handle);
    }, [searchInput, filters.search, setSearchParams]);

    function openDelete(id: number) {
        setNotice(null);
        setDeleteError(null);
        setDeleting(products.data?.items.find((product) => product.id === id) ?? null);
    }

    function closeForm() {
        setLocalFormTarget(null);
        if (searchParams.has('edit')) {
            setSearchParams(
                (params) => {
                    const next = new URLSearchParams(params);
                    next.delete('edit');
                    return next;
                },
                { replace: true },
            );
        }
    }

    async function confirmDelete() {
        if (!deleting || remove.isPending) return;
        setDeleteError(null);
        try {
            await remove.mutateAsync(deleting.id);
            setNotice(t('products.delete.deleted', { sku: deleting.sku }));
            setDeleting(null);
        } catch (error) {
            setDeleteError(getSafeErrorMessage(error) || t('products.delete.failed'));
        }
    }

    return (
        <ListPage title={t('pages.products.title')} description={t('pages.products.description')}>
            <section className="po-list-panel po-products-content">
                {notice && (
                    <p className="po-products-notice" role="status">
                        {notice}
                    </p>
                )}
                {products.isError && products.data && <QueryRefreshNotice onRetry={() => void products.refetch()} />}
                <ProductsTable
                    toolbar={
                        <div className="po-list-toolbar-search-actions">
                            <ListSearch
                                label={t('products.filters.search')}
                                placeholder={t('products.filters.searchPlaceholder')}
                                value={searchInput}
                                onChange={setSearchInput}
                            />
                            <div className="po-products-toolbar-actions">
                                <Button
                                    size="sm"
                                    variant="secondary"
                                    onPress={() => {
                                        setNotice(null);
                                        setImporting(true);
                                    }}
                                >
                                    <Download size={16} aria-hidden="true" /> {t('products.import.title')}
                                </Button>
                                <Button
                                    size="sm"
                                    variant="primary"
                                    className="po-list-new-order"
                                    onPress={() => {
                                        setNotice(null);
                                        setLocalFormTarget({ id: null });
                                    }}
                                >
                                    <Plus size={16} aria-hidden="true" /> {t('products.actions.new')}
                                </Button>
                            </div>
                        </div>
                    }
                    error={
                        products.isError && !products.data ? (
                            <ErrorState error={products.error} onRetry={() => void products.refetch()} />
                        ) : undefined
                    }
                    data={products.data}
                    loading={products.isPending}
                    filtered={Boolean(filters.search)}
                    onEdit={(id) => {
                        setNotice(null);
                        setLocalFormTarget({ id });
                    }}
                    onDelete={openDelete}
                    onPage={(page) => setSearchParams((params) => withProductFilters(params, { page }))}
                />
            </section>
            <ProductFormDialog
                target={formTarget}
                onClose={closeForm}
                onSaved={(product) => {
                    setNotice(
                        t(formTarget?.id === null ? 'products.form.created' : 'products.form.saved', {
                            sku: product.sku,
                        }),
                    );
                    closeForm();
                }}
            />
            {importing && (
                <ProductImportDialog
                    onClose={() => setImporting(false)}
                    onImported={(count) => {
                        setImporting(false);
                        setSearchParams((params) => withProductFilters(params, { page: 1, search: '' }));
                        setNotice(t('products.import.success', { count }));
                    }}
                />
            )}
            <ProductDeleteDialog
                product={deleting}
                isPending={remove.isPending}
                error={deleteError}
                onClose={() => setDeleting(null)}
                onConfirm={() => void confirmDelete()}
            />
        </ListPage>
    );
}
