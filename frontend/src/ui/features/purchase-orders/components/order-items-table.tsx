import { Table } from '@heroui/react';
import { useTranslation } from 'react-i18next';
import type { POItem } from '@/infra/api/po-automation/contracts/common';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { EmptyState } from '@/ui/components/empty-state';
import { formatOrderQuantity, formatOrderTaxRate, formatOrderUnitPrice } from '../order-detail-format';
import { formatOrderAmount } from '../orders-format';

type OrderItemsTableProps = { items: POItem[] };

/** Read-only HeroUI v3 table. Product details include code and HSN without an oversized grid. */
export function OrderItemsTable({ items }: OrderItemsTableProps) {
    const { t } = useTranslation(commonNamespace);
    return (
        <Table className="po-order-detail-items-table">
            <Table.ScrollContainer className="po-order-detail-items-scroll">
                <Table.Content aria-label={t('orders.detail.items.tableLabel')}>
                    <Table.Header>
                        <Table.Column id="line">{t('orders.detail.items.line')}</Table.Column>
                        <Table.Column id="product" isRowHeader>
                            {t('orders.detail.items.product')}
                        </Table.Column>
                        <Table.Column id="qty">{t('orders.detail.items.quantity')}</Table.Column>
                        <Table.Column id="price">{t('orders.detail.items.unitPrice')}</Table.Column>
                        <Table.Column id="tax">{t('orders.detail.items.taxRate')}</Table.Column>
                        <Table.Column id="amount">{t('orders.detail.items.amount')}</Table.Column>
                    </Table.Header>
                    <Table.Body
                        items={items}
                        renderEmptyState={() => <EmptyState title={t('orders.detail.items.empty')} />}
                    >
                        {(item) => (
                            <Table.Row id={item.lineNumber}>
                                <Table.Cell>
                                    <span className="po-order-detail-line-num">{item.sourceLineNumber || item.lineNumber}</span>
                                </Table.Cell>
                                <Table.Cell>
                                    <div className="po-order-detail-product">
                                        <strong>{item.description || '—'}</strong>
                                        {item.notes && (
                                            <span className="po-order-detail-line-notes">
                                                {t('orders.detail.items.notes')}: {item.notes}
                                            </span>
                                        )}
                                        <span>
                                            {t('orders.detail.items.productCode')}: {item.productCode || '—'}
                                        </span>
                                        <div className="po-order-detail-product-meta">
                                            <span>
                                                {t('orders.detail.items.hsn')}: {item.hsnCode || '—'}
                                            </span>
                                        </div>
                                    </div>
                                </Table.Cell>
                                <Table.Cell>
                                    <div className="po-order-detail-quantity">
                                        <span>{formatOrderQuantity(item.quantity)}</span>
                                        <small>{item.uom || '—'}</small>
                                    </div>
                                </Table.Cell>
                                <Table.Cell>
                                    <span className="po-order-detail-number">
                                        {formatOrderUnitPrice(item.unitPrice)}
                                    </span>
                                </Table.Cell>
                                <Table.Cell>
                                    <span className="po-order-detail-number">{formatOrderTaxRate(item.taxRate)}</span>
                                </Table.Cell>
                                <Table.Cell>
                                    <strong className="po-order-detail-number">
                                        {formatOrderAmount(item.lineAmount)}
                                    </strong>
                                </Table.Cell>
                            </Table.Row>
                        )}
                    </Table.Body>
                </Table.Content>
            </Table.ScrollContainer>
        </Table>
    );
}
