import { useState, type ReactNode } from 'react';
import { Button, Table } from '@heroui/react';
import { ArrowDown, ArrowUp, ChevronsUpDown, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { EmptyState } from '@/ui/components/empty-state';
import { LineItemsPreview } from './line-items-preview';
import { ListPagination, type ListPageInfo } from './list-pagination';

export type ListRow = { id: number; label: string; itemCount: number; cells: ReactNode[] };
export type ListColumn = { id: string; label: string; className?: string; isItemCount?: boolean; sortKey?: string };
export type ListSort = { column: string; direction: 'ascending' | 'descending' };
export type ListTableToolbar = { search: ReactNode };

/** Shared HeroUI table structure with accessible, lazy-loaded detail rows. */
export function ExpandableListTable({
    rows,
    columns,
    kind,
    label,
    isLoading,
    emptyTitle,
    emptyDescription,
    data,
    onPageChange,
    toolbar,
    error,
    sort,
    defaultSort,
    onSortChange,
}: {
    rows: ListRow[];
    columns: ListColumn[];
    kind: 'orders' | 'requests';
    label: string;
    isLoading: boolean;
    emptyTitle: string;
    emptyDescription: string;
    data?: ListPageInfo;
    onPageChange: (page: number) => void;
    toolbar?: ListTableToolbar;
    error?: ReactNode;
    sort?: ListSort;
    defaultSort?: ListSort;
    onSortChange?: (sort: ListSort | undefined) => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const [expanded, setExpanded] = useState<number | null>(null);
    const visibleColumns = columns.map((column, index) => ({ ...column, index }));
    const effectiveSort = sort ?? defaultSort;
    const entries = rows.flatMap((row) => [
        { id: String(row.id), row, detail: false },
        ...(expanded === row.id ? [{ id: `${row.id}-detail`, row, detail: true }] : []),
    ]);
    const toggle = (id: number) => setExpanded((current) => (current === id ? null : id));
    const hasItemCountColumn = visibleColumns.some((column) => column.isItemCount);
    const renderItemCount = (row: ListRow, standalone = false) => (
        <button
            type="button"
            className={`po-list-item-count${standalone ? ' po-list-items-button' : ''}`}
            disabled={row.itemCount === 0}
            onClick={() => toggle(row.id)}
            aria-expanded={expanded === row.id}
            title={t(expanded === row.id ? 'lists.hideLineItems' : 'lists.showLineItems')}
            aria-controls={expanded === row.id ? `po-${kind}-${row.id}-items` : undefined}
        >
            {t('lists.itemCount', { count: row.itemCount })}
        </button>
    );
    return (
        <section className="po-list-collection" aria-label={label}>
            {toolbar && (
                <header className="po-list-card-header">
                    <div className="po-list-card-header-content">
                        <div className="po-list-toolbar">{toolbar.search}</div>
                    </div>
                </header>
            )}
            {error ? (
                <div className="po-list-error">{error}</div>
            ) : (
                <Table className={`po-list-table po-list-table--${kind}`}>
                    <Table.ScrollContainer className="po-list-card-body">
                        <Table.Content
                            aria-label={label}
                            className="po-list-table-content"
                            sortDescriptor={
                                effectiveSort
                                    ? {
                                          column:
                                              visibleColumns.find((column) => column.sortKey === effectiveSort.column)
                                                  ?.id ?? effectiveSort.column,
                                          direction: effectiveSort.direction,
                                      }
                                    : undefined
                            }
                            onSortChange={(next) => {
                                const column = visibleColumns.find((column) => column.id === next.column);
                                if (!column?.sortKey) return;
                                // Clearing an explicit sort restores the server's default ordering.
                                const sameColumn = sort?.column === column.sortKey;
                                onSortChange?.(
                                    sameColumn && sort.direction === 'descending'
                                        ? undefined
                                        : {
                                              column: column.sortKey,
                                              direction: sameColumn ? 'descending' : 'ascending',
                                          },
                                );
                            }}
                        >
                            <Table.Header>
                                {visibleColumns.map((column, index) => (
                                    <Table.Column
                                        key={column.id}
                                        id={column.id}
                                        isRowHeader={index === 0}
                                        className={column.className}
                                        allowsSorting={Boolean(column.sortKey && onSortChange)}
                                    >
                                        {({ sortDirection }) => (
                                            <span
                                                className="po-list-column-heading"
                                                title={
                                                    column.sortKey
                                                        ? t(
                                                              sort?.column === column.sortKey && sort.direction === 'descending'
                                                                  ? 'lists.resetSort'
                                                                  : sort?.column === column.sortKey
                                                                    ? 'lists.sortDescending'
                                                                    : 'lists.sortAscending',
                                                              { column: column.label },
                                                          )
                                                        : undefined
                                                }
                                            >
                                                {column.label}
                                                {column.sortKey &&
                                                    onSortChange &&
                                                    (sortDirection === 'ascending' ? (
                                                        <ArrowUp size={14} aria-hidden="true" />
                                                    ) : sortDirection === 'descending' ? (
                                                        <ArrowDown size={14} aria-hidden="true" />
                                                    ) : (
                                                        <ChevronsUpDown size={14} aria-hidden="true" />
                                                    ))}
                                            </span>
                                        )}
                                    </Table.Column>
                                ))}
                            </Table.Header>
                            <Table.Body
                                items={entries}
                                renderEmptyState={() =>
                                    isLoading ? (
                                        <div className="po-list-loading" role="status">
                                            {t(kind === 'orders' ? 'orders.table.loading' : 'requests.table.loading')}
                                        </div>
                                    ) : (
                                        <EmptyState title={emptyTitle} description={emptyDescription} />
                                    )
                                }
                            >
                                {({ id, row, detail }) =>
                                    detail ? (
                                        <Table.Row
                                            id={id}
                                            textValue={t('lists.lineItems')}
                                            className="po-list-detail-row"
                                        >
                                            <Table.Cell colSpan={visibleColumns.length}>
                                                <div id={`po-${kind}-${row.id}-items`}>
                                                    <LineItemsPreview id={row.id} kind={kind} />
                                                </div>
                                            </Table.Cell>
                                        </Table.Row>
                                    ) : (
                                        <Table.Row
                                            id={id}
                                            textValue={row.label}
                                            className={`po-list-document-row${expanded === row.id ? ' is-expanded' : ''}`}
                                            onAction={row.itemCount > 0 ? () => toggle(row.id) : undefined}
                                        >
                                            {visibleColumns.map(({ index, id: columnId, className, isItemCount }) => (
                                                <Table.Cell key={columnId} className={className}>
                                                    {index === 0 ? (
                                                        <div className="po-list-identity-cell">
                                                            <Button
                                                                isIconOnly
                                                                size="sm"
                                                                variant="ghost"
                                                                className="po-list-expand"
                                                                isDisabled={row.itemCount === 0}
                                                                aria-label={t(
                                                                    expanded === row.id
                                                                        ? 'lists.collapseItems'
                                                                        : 'lists.expandItems',
                                                                    { name: row.label },
                                                                )}
                                                                aria-expanded={expanded === row.id}
                                                                aria-controls={
                                                                    expanded === row.id
                                                                        ? `po-${kind}-${row.id}-items`
                                                                        : undefined
                                                                }
                                                                onPress={() => toggle(row.id)}
                                                            >
                                                                <ChevronRight
                                                                    size={16}
                                                                    className={
                                                                        expanded === row.id ? 'is-expanded' : undefined
                                                                    }
                                                                    aria-hidden="true"
                                                                />
                                                            </Button>
                                                            <div className="po-list-identity">
                                                                {row.cells[index]}
                                                                {!hasItemCountColumn && renderItemCount(row)}
                                                            </div>
                                                        </div>
                                                    ) : isItemCount ? (
                                                        renderItemCount(row, true)
                                                    ) : (
                                                        row.cells[index]
                                                    )}
                                                </Table.Cell>
                                            ))}
                                        </Table.Row>
                                    )
                                }
                            </Table.Body>
                        </Table.Content>
                    </Table.ScrollContainer>
                    {data && (
                        <Table.Footer className="po-list-card-footer">
                            <div className="po-list-card-footer-content">
                                <ListPagination data={data} kind={kind} onPageChange={onPageChange} />
                            </div>
                        </Table.Footer>
                    )}
                </Table>
            )}
        </section>
    );
}
