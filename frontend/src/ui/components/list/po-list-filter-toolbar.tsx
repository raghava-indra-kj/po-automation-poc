import type { ReactNode } from 'react';
import type { CustomerScope } from '@/infra/api/po-automation/customers';
import { filterRangeError, type POListFilters } from '@/infra/api/po-automation/contracts/list-filters';
import type { DocumentSource, RequestStatus } from '@/infra/api/po-automation/contracts/common';
import { RequestStatusFilter } from '@/ui/features/requests/components/request-status-filter';
import { CustomerLookup, POListFiltersButton } from './po-list-filters';
import { POFilterDateRange } from './po-filter-date-range';

type Filters = POListFilters & { status?: RequestStatus; source?: DocumentSource };

export function POListFilterToolbar({
    scope,
    filters,
    onApply,
    search,
    actions,
}: {
    scope: CustomerScope;
    filters: Filters;
    onApply: (changes: Filters) => void;
    search: ReactNode;
    actions: ReactNode;
}) {
    return (
        <div className="po-filter-toolbar @container/po-toolbar" data-scope={scope}>
            <div className="po-list-toolbar-search-actions">
                <div className="po-list-toolbar-search-filters">
                    {search}
                    <div
                        className={`po-list-inline-customer hidden ${scope === 'requests' ? '@min-[1040px]/po-toolbar:block' : '@min-[1180px]/po-toolbar:block'}`}
                    >
                        <CustomerLookup
                            scope={scope}
                            value={filters.customer}
                            onChange={(customer) => onApply({ customer })}
                        />
                    </div>
                    <div
                        className={`po-list-inline-date hidden ${scope === 'requests' ? '@min-[1300px]/po-toolbar:block' : '@min-[1480px]/po-toolbar:block'}`}
                    >
                        <POFilterDateRange
                            key={`${filters.dateFrom || ''}/${filters.dateTo || ''}`}
                            dates={filters}
                            inline
                            onChange={(dates) => {
                                if (!filterRangeError(dates)) onApply(dates);
                            }}
                        />
                    </div>
                    {scope === 'requests' && (
                        <div className="po-list-inline-status hidden @min-[1520px]/po-toolbar:block">
                            <RequestStatusFilter status={filters.status} onChange={(status) => onApply({ status })} />
                        </div>
                    )}
                    <POListFiltersButton scope={scope} filters={filters} onApply={onApply} />
                </div>
                <div className="po-list-toolbar-actions">{actions}</div>
            </div>
        </div>
    );
}
