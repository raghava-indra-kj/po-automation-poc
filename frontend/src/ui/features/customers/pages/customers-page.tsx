import { useEffect, useState } from 'react';
import { Button } from '@heroui/react';
import { Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import type { CustomerSummary } from '@/infra/api/po-automation/contracts/customers';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { ErrorState } from '@/ui/components/error-state';
import { getSafeErrorMessage } from '@/ui/components/get-safe-error-message';
import { ListPage } from '@/ui/components/list/list-page';
import { ListSearch } from '@/ui/components/list/list-search';
import { QueryRefreshNotice } from '@/ui/components/query-refresh-notice';
import { CustomerDeleteDialog } from '../components/customer-delete-dialog';
import { CustomerFormDialog, type CustomerFormTarget } from '../components/customer-form-dialog';
import { CustomersTable } from '../components/customers-table';
import { CUSTOMERS_SEARCH_DELAY_MS, parseCustomerFilters, withCustomerFilters } from '../customers-filters';
import { useCustomerMasterList, useDeleteCustomer } from '../customers-queries';
// The customer screens share the product master's list, form and dialog styles.
import '../../products/products.css';
import '../customers.css';

/** Customer master maintenance: who sends purchase orders and where their orders are delivered. */
export default function CustomersPage() {
    const { t } = useTranslation(commonNamespace);
    const [searchParams, setSearchParams] = useSearchParams();
    const filters = parseCustomerFilters(searchParams);
    const [searchInput, setSearchInput] = useState(filters.search);
    const customers = useCustomerMasterList(filters);
    const remove = useDeleteCustomer();
    const [formTarget, setFormTarget] = useState<CustomerFormTarget | null>(null);
    const [deleting, setDeleting] = useState<CustomerSummary | null>(null);
    const [deleteError, setDeleteError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    useEffect(() => {
        setSearchInput(filters.search);
    }, [filters.search]);

    // Records may change while a bookmarked page is open; clamp to the last valid page.
    useEffect(() => {
        const result = customers.data;
        if (result && filters.page > Math.max(1, result.totalPages)) {
            setSearchParams((params) => withCustomerFilters(params, { page: Math.max(1, result.totalPages) }), {
                replace: true,
            });
        }
    }, [customers.data, filters.page, setSearchParams]);

    useEffect(() => {
        if (searchInput.trim() === filters.search) return;
        const handle = window.setTimeout(() => {
            setSearchParams((params) => withCustomerFilters(params, { search: searchInput }), { replace: true });
        }, CUSTOMERS_SEARCH_DELAY_MS);
        return () => window.clearTimeout(handle);
    }, [searchInput, filters.search, setSearchParams]);

    function openDelete(id: number) {
        setNotice(null);
        setDeleteError(null);
        setDeleting(customers.data?.items.find((customer) => customer.id === id) ?? null);
    }

    async function confirmDelete() {
        if (!deleting || remove.isPending) return;
        setDeleteError(null);
        try {
            await remove.mutateAsync(deleting.id);
            setNotice(t('customers.delete.deleted', { name: deleting.name }));
            setDeleting(null);
        } catch (error) {
            setDeleteError(getSafeErrorMessage(error) || t('customers.delete.failed'));
        }
    }

    return (
        <ListPage title={t('pages.customers.title')} description={t('pages.customers.description')}>
            <section className="po-list-panel po-products-content">
                {notice && (
                    <p className="po-products-notice" role="status">
                        {notice}
                    </p>
                )}
                {customers.isError && customers.data && <QueryRefreshNotice onRetry={() => void customers.refetch()} />}
                <CustomersTable
                    toolbar={
                        <div className="po-list-toolbar-search-actions">
                            <ListSearch
                                label={t('customers.filters.search')}
                                placeholder={t('customers.filters.searchPlaceholder')}
                                value={searchInput}
                                onChange={setSearchInput}
                            />
                            <Button
                                size="sm"
                                variant="primary"
                                className="po-list-new-order"
                                onPress={() => {
                                    setNotice(null);
                                    setFormTarget({ id: null });
                                }}
                            >
                                <Plus size={16} aria-hidden="true" /> {t('customers.actions.new')}
                            </Button>
                        </div>
                    }
                    error={
                        customers.isError && !customers.data ? (
                            <ErrorState error={customers.error} onRetry={() => void customers.refetch()} />
                        ) : undefined
                    }
                    data={customers.data}
                    loading={customers.isPending}
                    filtered={Boolean(filters.search)}
                    onEdit={(id) => {
                        setNotice(null);
                        setFormTarget({ id });
                    }}
                    onDelete={openDelete}
                    onPage={(page) => setSearchParams((params) => withCustomerFilters(params, { page }))}
                />
            </section>
            <CustomerFormDialog
                target={formTarget}
                onClose={() => setFormTarget(null)}
                onSaved={(customer) => {
                    setNotice(
                        t(formTarget?.id === null ? 'customers.form.created' : 'customers.form.saved', {
                            name: customer.name,
                        }),
                    );
                    setFormTarget(null);
                }}
            />
            <CustomerDeleteDialog
                customer={deleting}
                isPending={remove.isPending}
                error={deleteError}
                onClose={() => setDeleting(null)}
                onConfirm={() => void confirmDelete()}
            />
        </ListPage>
    );
}
