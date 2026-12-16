import type { ReactNode } from 'react';
import { Table } from '@heroui/react';
import { Pencil, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ProductList } from '@/infra/api/po-automation/contracts/products';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { formatINRAmount } from '@/core/formatting/currency';
import { EmptyState } from '@/ui/components/empty-state';
import { ListIconButton } from '@/ui/components/list/list-icon-button';
import { ListPagination } from '@/ui/components/list/list-pagination';
import { trimDecimal } from '@/core/formatting/decimal';
import { ProductImage } from './product-image';
import { formatProductUpdatedAt } from '../products-format';

type ProductsTableProps = {
    toolbar: ReactNode;
    error?: ReactNode;
    data: ProductList | undefined;
    loading: boolean;
    filtered: boolean;
    onEdit: (id: number) => void;
    onDelete: (id: number) => void;
    onPage: (page: number) => void;
};

/** One row per product master record; discount slabs are shown in the edit form. */
export function ProductsTable({
    toolbar,
    error,
    data,
    loading,
    filtered,
    onEdit,
    onDelete,
    onPage,
}: ProductsTableProps) {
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
                <Table className="po-list-table po-list-table--products">
                    <Table.ScrollContainer className="po-list-card-body">
                        <Table.Content className="po-list-table-content" aria-label={t('products.table.label')}>
                            <Table.Header>
                                <Table.Column id="name" isRowHeader className="po-products-name-column">
                                    {t('products.table.name')}
                                </Table.Column>
                                <Table.Column id="sku" className="po-products-sku-column">
                                    {t('products.table.sku')}
                                </Table.Column>
                                <Table.Column id="uom" className="po-products-uom-column">
                                    {t('products.table.uom')}
                                </Table.Column>
                                <Table.Column id="shipperSize" className="po-list-numeric">
                                    {t('products.table.shipperSize')}
                                </Table.Column>
                                <Table.Column id="listPrice" className="po-list-numeric">
                                    {t('products.table.listPrice')}
                                </Table.Column>
                                <Table.Column id="taxRate" className="po-list-numeric">
                                    {t('products.table.taxRate')}
                                </Table.Column>
                                <Table.Column id="updated" className="po-list-date-column">
                                    {t('products.table.updated')}
                                </Table.Column>
                                <Table.Column id="actions" className="po-list-action-column">
                                    {t('products.table.actions')}
                                </Table.Column>
                            </Table.Header>
                            <Table.Body
                                items={data?.items ?? []}
                                renderEmptyState={() =>
                                    loading ? (
                                        <div role="status" className="po-list-loading">
                                            {t('products.table.loading')}
                                        </div>
                                    ) : (
                                        <EmptyState
                                            title={t(
                                                filtered
                                                    ? 'products.table.noMatchesTitle'
                                                    : 'products.table.emptyTitle',
                                            )}
                                        />
                                    )
                                }
                            >
                                {(product) => (
                                    <Table.Row id={product.id} textValue={product.sku} className="po-list-document-row">
                                        <Table.Cell>
                                            <div className="po-product-identity">
                                                <ProductImage url={product.imageUrl} />
                                                <span className="po-products-name">{product.name}</span>
                                            </div>
                                        </Table.Cell>
                                        <Table.Cell>
                                            <strong className="po-products-sku">{product.sku}</strong>
                                        </Table.Cell>
                                        <Table.Cell>{product.uom}</Table.Cell>
                                        <Table.Cell className="po-list-numeric">{product.shipperSize}</Table.Cell>
                                        <Table.Cell className="po-list-numeric">
                                            {formatINRAmount(product.listPrice, 4)}
                                        </Table.Cell>
                                        <Table.Cell className="po-list-numeric">{`${trimDecimal(product.taxRate)}%`}</Table.Cell>
                                        <Table.Cell>
                                            <span className="po-list-date">
                                                {formatProductUpdatedAt(product.updatedAt)}
                                            </span>
                                        </Table.Cell>
                                        <Table.Cell>
                                            <div className="po-list-icon-actions">
                                                <ListIconButton
                                                    label={t('products.actions.editProduct', { sku: product.sku })}
                                                    icon={<Pencil size={16} aria-hidden="true" />}
                                                    onPress={() => onEdit(product.id)}
                                                />
                                                <ListIconButton
                                                    label={t('products.actions.deleteProduct', { sku: product.sku })}
                                                    icon={<Trash2 size={16} aria-hidden="true" />}
                                                    tone="danger"
                                                    onPress={() => onDelete(product.id)}
                                                />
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
                                <ListPagination data={data} kind="products" onPageChange={onPage} />
                            </div>
                        </Table.Footer>
                    )}
                </Table>
            )}
        </section>
    );
}
