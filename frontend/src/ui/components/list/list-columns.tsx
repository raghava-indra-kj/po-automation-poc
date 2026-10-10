import { Button, Popover } from '@heroui/react';
import { Columns3 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';
import type { ListColumn } from './expandable-list-table';

export function ListColumns({
    columns,
    hidden,
    onToggle,
}: {
    columns: ListColumn[];
    hidden: Set<string>;
    onToggle: (id: string) => void;
}) {
    const { t } = useTranslation(commonNamespace);
    return (
        <Popover>
            <Button variant="secondary" size="sm" className="po-list-control">
                <Columns3 size={17} aria-hidden="true" />
                {t('lists.columns')}
            </Button>
            <Popover.Content placement="bottom start" className="po-list-columns-popover">
                <Popover.Dialog>
                    <Popover.Heading>{t('lists.columns')}</Popover.Heading>
                    {columns.map((column, index) => (
                        <label key={column.id}>
                            <input
                                type="checkbox"
                                checked={!hidden.has(column.id)}
                                disabled={index === 0 || column.id === 'action'}
                                onChange={() => onToggle(column.id)}
                            />
                            {column.label}
                        </label>
                    ))}
                </Popover.Dialog>
            </Popover.Content>
        </Popover>
    );
}
