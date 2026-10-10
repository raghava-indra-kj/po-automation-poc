import { useState, type ReactNode } from 'react';
import { Button, Table } from '@heroui/react';
import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { EmptyState } from '@/ui/components/empty-state';
import { LineItemsPreview } from './line-items-preview';
import { ListPagination, type ListPageInfo } from './list-pagination';
import { ListColumns } from './list-columns';

export type ListRow = { id: number; label: string; itemCount: number; cells: ReactNode[] };
export type ListColumn = { id: string; label: string; className?: string; defaultHidden?: boolean };
export type ListTableToolbar = { heading?: ReactNode; actions?: ReactNode; search: ReactNode };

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
    onPageSizeChange,
    toolbar,
    error,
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
    onPageSizeChange: (size: number) => void;
    toolbar?: ListTableToolbar;
    error?: ReactNode;
}) {
    const { t } = useTranslation(commonNamespace);
    const [expanded, setExpanded] = useState<number | null>(null);
    const [hiddenColumns, setHiddenColumns] = useState(
        () => new Set(columns.filter((column) => column.defaultHidden).map((column) => column.id)),
    );
    const visibleColumns = columns
        .map((column, index) => ({ ...column, index }))
        .filter((column) => !hiddenColumns.has(column.id));
    const entries = rows.flatMap((row) => [
        { id: String(row.id), row, detail: false },
        ...(expanded === row.id ? [{ id: `${row.id}-detail`, row, detail: true }] : []),
    ]);
    const toggle = (id: number) => setExpanded((current) => (current === id ? null : id));
    return (
        <div className="po-list-collection">
            {toolbar && (
                <>
                    {toolbar.heading && <div className="po-list-collection-heading">{toolbar.heading}</div>}
                    <div className="po-list-toolbar">
                        <div className="po-list-toolbar-actions">
                            {toolbar.actions}
                            <ListColumns
                                columns={columns}
                                hidden={hiddenColumns}
                                onToggle={(id) =>
                                    setHiddenColumns((current) => {
                                        const next = new Set(current);
                                        if (next.has(id)) next.delete(id);
                                        else next.add(id);
                                        return next;
                                    })
                                }
                            />
                        </div>
                        {toolbar.search}
                    </div>
                </>
            )}
            {error ? (
                <div className="po-list-error">{error}</div>
            ) : (
                <Table className="po-list-table">
                    <Table.ScrollContainer>
                        <Table.Content aria-label={label} className="po-list-table-content">
                            <Table.Header>
                                {visibleColumns.map((column, index) => (
                                    <Table.Column
                                        key={column.id}
                                        id={column.id}
                                        isRowHeader={index === 0}
                                        className={column.className}
                                    >
                                        {column.label}
                                    </Table.Column>
                                ))}
                            </Table.Header>
                            <Table.Body
                                items={entries}
                                renderEmptyState={() =>
                                    isLoading ? (
                                        <div className="po-list-loading" role="status">
                                            {t('lists.loading')}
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
                                            className="po-list-document-row"
                                            onAction={row.itemCount > 0 ? () => toggle(row.id) : undefined}
                                        >
                                            {visibleColumns.map(({ index, id: columnId, className }) => (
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
                                                                <button
                                                                    type="button"
                                                                    className="po-list-item-count"
                                                                    disabled={row.itemCount === 0}
                                                                    onClick={() => toggle(row.id)}
                                                                    aria-expanded={expanded === row.id}
                                                                >
                                                                    {t('lists.itemCount', { count: row.itemCount })}
                                                                </button>
                                                            </div>
                                                        </div>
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
                        <Table.Footer>
                            <ListPagination
                                data={data}
                                onPageChange={onPageChange}
                                onPageSizeChange={onPageSizeChange}
                            />
                        </Table.Footer>
                    )}
                </Table>
            )}
        </div>
    );
}
