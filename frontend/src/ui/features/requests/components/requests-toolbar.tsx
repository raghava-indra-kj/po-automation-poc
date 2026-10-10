import { Button, Popover } from '@heroui/react';
import { SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DocumentSource, RequestStatus } from '@/infra/api/po-automation/contracts/common';
import { commonNamespace } from '@/infra/i18n/namespaces';

export function RequestsToolbar({
    status,
    onStatusChange,
    source,
    onSourceChange,
    onReset,
}: {
    status: RequestStatus | undefined;
    onStatusChange: (value: RequestStatus | undefined) => void;
    source: DocumentSource | undefined;
    onSourceChange: (value: DocumentSource | undefined) => void;
    onReset: () => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const [open, setOpen] = useState(false);
    const count = Number(Boolean(status)) + Number(Boolean(source));
    return (
        <div className="po-list-tools">
            <Popover isOpen={open} onOpenChange={setOpen}>
                <Button variant="secondary" size="sm" className="po-list-control" aria-label={t('lists.filters')}>
                    <SlidersHorizontal size={16} aria-hidden="true" />
                    {t('lists.filters')}
                    {count > 0 && <span className="po-list-count">{count}</span>}
                </Button>
                <Popover.Content placement="bottom start" className="po-list-filter-popover">
                    <Popover.Dialog>
                        <Popover.Heading>{t('lists.filters')}</Popover.Heading>
                        <label>
                            {t('requests.filters.status')}
                            <select
                                value={status ?? ''}
                                onChange={(event) =>
                                    onStatusChange((event.target.value || undefined) as RequestStatus | undefined)
                                }
                            >
                                <option value="">{t('requests.filters.allStatuses')}</option>
                                <option value="PENDING_REVIEW">{t('statuses.pendingReview')}</option>
                                <option value="PROCESSING">{t('statuses.processing')}</option>
                                <option value="FAILED">{t('statuses.failed')}</option>
                                <option value="ACCEPTED">{t('statuses.accepted')}</option>
                                <option value="REJECTED">{t('statuses.rejected')}</option>
                            </select>
                        </label>
                        <label>
                            {t('requests.filters.source')}
                            <select
                                value={source ?? ''}
                                onChange={(event) =>
                                    onSourceChange((event.target.value || undefined) as DocumentSource | undefined)
                                }
                            >
                                <option value="">{t('requests.filters.allSources')}</option>
                                <option value="GMAIL">{t('sources.gmail')}</option>
                                <option value="UPLOAD">{t('sources.upload')}</option>
                            </select>
                        </label>
                        <div className="po-list-filter-actions">
                            <Button size="sm" variant="ghost" isDisabled={!count} onPress={onReset}>
                                {t('lists.resetFilters')}
                            </Button>
                            <Button size="sm" onPress={() => setOpen(false)}>
                                {t('lists.done')}
                            </Button>
                        </div>
                    </Popover.Dialog>
                </Popover.Content>
            </Popover>
        </div>
    );
}
