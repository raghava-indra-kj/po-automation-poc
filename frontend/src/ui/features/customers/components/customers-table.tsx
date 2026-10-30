import type { ReactNode } from 'react';
import { Button, Table } from '@heroui/react';
import { Pencil, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CustomerList } from '@/infra/api/po-automation/contracts/customers';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { EmptyState } from '@/ui/components/empty-state';
import { ListPagination } from '@/ui/components/list/list-pagination';
import { formatProductUpdatedAt } from '../../products/products-format';

type CustomersTableProps = {
    toolbar: ReactNode;
    error?: ReactNode;
    data: CustomerList | undefined;
    loading: boolean;
    filtered: boolean;
    onEdit: (id: number) => void;
    onDelete: (id: number) => void;
    onPage: (page: number) => void;
};

/** One row per customer; delivery addresses are edited in the customer form. */
export function CustomersTable({
    toolbar,
    error,
    data,
    loading,
    filtered,
    onEdit,
    onDelete,
    onPage,
}: CustomersTableProps) {
    const { t } = useTranslation(commonNamespace);
    return (
        <section className="po-list-collection">
            <header className="po-list-card-header">
                <div className="po-list-card-header-content">
                    <div className="po-list-toolbar">{toolbar}</div>
                </div>
            </header>
            {error ? (
                <div className="po-list-error">{error}</div>
            ) : (
                <Table className="po-list-table po-list-table--customers">
                    <Table.ScrollContainer className="po-list-card-body">
                        <Table.Content className="po-list-table-content" aria-label={t('customers.table.label')}>
                            <Table.Header>
                                <Table.Column id="name" isRowHeader className="po-products-name-column">
                                    {t('customers.table.name')}
                                </Table.Column>
                                <Table.Column id="gstin">{t('customers.table.gstin')}</Table.Column>
                                <Table.Column id="email">{t('customers.table.email')}</Table.Column>
                                <Table.Column id="addresses" className="po-list-numeric">
                                    {t('customers.table.addresses')}
                                </Table.Column>
                                <Table.Column id="updated" className="po-list-date-column">
                                    {t('customers.table.updated')}
                                </Table.Column>
                                <Table.Column id="actions" className="po-list-action-column">
                                    {t('customers.table.actions')}
                                </Table.Column>
                            </Table.Header>
                            <Table.Body
                                items={data?.items ?? []}
                                renderEmptyState={() =>
                                    loading ? (
                                        <div role="status" className="po-list-loading">
                                            {t('customers.table.loading')}
                                        </div>
                                    ) : (
                                        <EmptyState
                                            title={t(
                                                filtered
                                                    ? 'customers.table.noMatchesTitle'
                                                    : 'customers.table.emptyTitle',
                                            )}
                                        />
                                    )
                                }
                            >
                                {(customer) => (
                                    <Table.Row
                                        id={customer.id}
                                        textValue={customer.name}
                                        className="po-list-document-row"
                                    >
                                        <Table.Cell>
                                            <strong className="po-products-sku">{customer.name}</strong>
                                        </Table.Cell>
                                        <Table.Cell>{customer.gstin ?? '—'}</Table.Cell>
                                        <Table.Cell>{customer.contactEmail ?? '—'}</Table.Cell>
                                        <Table.Cell className="po-list-numeric">{customer.addressCount}</Table.Cell>
                                        <Table.Cell>
                                            <span className="po-list-date">
                                                {formatProductUpdatedAt(customer.updatedAt)}
                                            </span>
                                        </Table.Cell>
                                        <Table.Cell>
                                            <div className="po-products-actions">
                                                <Button
                                                    size="sm"
                                                    variant="ghost"
                                                    aria-label={t('customers.actions.editCustomer', {
                                                        name: customer.name,
                                                    })}
                                                    onPress={() => onEdit(customer.id)}
                                                >
                                                    <Pencil size={16} aria-hidden="true" />
                                                    {t('customers.actions.edit')}
                                                </Button>
                                                <Button
                                                    size="sm"
                                                    variant="ghost"
                                                    className="po-products-delete"
                                                    aria-label={t('customers.actions.deleteCustomer', {
                                                        name: customer.name,
                                                    })}
                                                    onPress={() => onDelete(customer.id)}
                                                >
                                                    <Trash2 size={16} aria-hidden="true" />
                                                    {t('customers.actions.delete')}
                                                </Button>
                                            </div>
                                        </Table.Cell>
                                    </Table.Row>
                                )}
                            </Table.Body>
                        </Table.Content>
                    </Table.ScrollContainer>
                    {data && (
                        <Table.Footer className="po-list-card-footer">
                            <div className="po-list-card-footer-content">
                                <ListPagination data={data} kind="customers" onPageChange={onPage} />
                            </div>
                        </Table.Footer>
                    )}
                </Table>
            )}
        </section>
    );
}
