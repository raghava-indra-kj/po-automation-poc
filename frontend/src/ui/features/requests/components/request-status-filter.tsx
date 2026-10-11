import { Label, ListBox, Select } from '@heroui/react';
import { ListFilter } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { requestStatusSchema, type RequestStatus } from '@/infra/api/po-automation/contracts/common';
import { commonNamespace } from '@/infra/i18n/namespaces';

const options = [
    { id: 'ALL', label: 'requests.filters.allStatuses' },
    { id: 'ACCEPTED', label: 'statuses.accepted' },
    { id: 'REJECTED', label: 'statuses.rejected' },
    { id: 'PENDING_REVIEW', label: 'statuses.pendingReview' },
    { id: 'PROCESSING', label: 'statuses.processing' },
    { id: 'FAILED', label: 'statuses.failed' },
] as const;

export function RequestStatusFilter({
    status,
    onChange,
}: {
    status: RequestStatus | undefined;
    onChange: (status: RequestStatus | undefined) => void;
}) {
    const { t } = useTranslation(commonNamespace);
    return (
        <Select
            className="po-list-status-filter"
            variant="secondary"
            aria-label={t('requests.filters.statusLabel')}
            value={status ?? 'ALL'}
            onChange={(value) => {
                const parsed = requestStatusSchema.safeParse(value);
                onChange(parsed.success ? parsed.data : undefined);
            }}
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
