import { Label, ListBox, Select } from '@heroui/react';
import { ListFilter } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';
import type { IssueStatusFilter } from '../processing-issues-filters';

const options = [
    { id: 'ALL', label: 'processing.filters.all' },
    { id: 'FAILED', label: 'statuses.failed' },
    { id: 'RETRY_WAIT', label: 'statuses.retryWait' },
] as const;

export function IssueStatusSelect({
    status,
    onChange,
}: {
    status: IssueStatusFilter;
    onChange: (status: IssueStatusFilter) => void;
}) {
    const { t } = useTranslation(commonNamespace);
    return (
        <Select
            className="po-list-status-filter"
            variant="secondary"
            aria-label={t('processing.filters.status')}
            value={status ?? 'ALL'}
            onChange={(value) => onChange(value === 'FAILED' || value === 'RETRY_WAIT' ? value : undefined)}
        >
            <Select.Trigger>
                <ListFilter size={16} aria-hidden="true" />
                <Select.Value />
                <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
                <ListBox>
                    {options.map((option) => (
                        <ListBox.Item key={option.id} id={option.id} textValue={t(option.label)}>
                            <Label>{t(option.label)}</Label>
                            <ListBox.ItemIndicator />
                        </ListBox.Item>
                    ))}
                </ListBox>
            </Select.Popover>
        </Select>
    );
}
