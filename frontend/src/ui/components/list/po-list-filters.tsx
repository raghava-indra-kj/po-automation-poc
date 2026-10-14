import { useEffect, useState } from 'react';
import {
    Button,
    Calendar,
    DateField,
    DatePicker,
    Input,
    Label,
    Modal,
    Popover,
    Spinner,
    TextField,
    Select,
    ListBox,
} from '@heroui/react';
import { parseDate } from '@internationalized/date';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Check, ChevronDown, ListFilter, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { poQueryKeys } from '@/ui/query/po-query-keys';
import { lookupCustomers, type CustomerScope } from '@/infra/api/po-automation/customers';
import {
    filterRangeError,
    poFilterKeys,
    poListFiltersSchema,
    type POListFilters,
} from '@/infra/api/po-automation/contracts/list-filters';
import {
    documentSourceSchema,
    type DocumentSource,
    type RequestStatus,
} from '@/infra/api/po-automation/contracts/common';
import { RequestStatusFilter } from '@/ui/features/requests/components/request-status-filter';
import './po-list-filters.css';

type DrawerFilters = POListFilters & { status?: RequestStatus; source?: DocumentSource };
const filterMinDate = parseDate('0001-01-01');
const filterMaxDate = parseDate('9999-12-31');

function FilterDatePicker({
    label,
    value,
    onChange,
}: {
    label: string;
    value?: string;
    onChange: (value: string | undefined) => void;
}) {
    return (
        <DatePicker
            className="po-filter-field po-filter-date-picker"
            value={value ? parseDate(value) : null}
            onChange={(date) => onChange(date?.toString())}
            minValue={filterMinDate}
            maxValue={filterMaxDate}
            granularity="day"
            shouldForceLeadingZeros
        >
            <Label>{label}</Label>
            <DateField.Group variant="primary" className="po-filter-control po-filter-date-control">
                <DateField.Input>{(segment) => <DateField.Segment segment={segment} />}</DateField.Input>
                <DateField.Suffix>
                    <DatePicker.Trigger>
                        <DatePicker.TriggerIndicator />
                    </DatePicker.Trigger>
                </DateField.Suffix>
            </DateField.Group>
            <DatePicker.Popover placement="bottom end">
                <Calendar aria-label={label} minValue={filterMinDate} maxValue={filterMaxDate}>
                    <Calendar.Header>
                        <Calendar.Heading />
                        <Calendar.NavButton slot="previous" />
                        <Calendar.NavButton slot="next" />
                    </Calendar.Header>
                    <Calendar.Grid>
                        <Calendar.GridHeader>
                            {(day) => <Calendar.HeaderCell>{day}</Calendar.HeaderCell>}
                        </Calendar.GridHeader>
                        <Calendar.GridBody>{(date) => <Calendar.Cell date={date} />}</Calendar.GridBody>
                    </Calendar.Grid>
                </Calendar>
            </DatePicker.Popover>
        </DatePicker>
    );
}

function CustomerLookup({
    scope,
    value,
    onChange,
}: {
    scope: CustomerScope;
    value?: string;
    onChange: (value: string | undefined) => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');
    const [lookupSearch, setLookupSearch] = useState('');
    useEffect(() => {
        const timer = window.setTimeout(() => setLookupSearch(search.trim().slice(0, 200)), 250);
        return () => window.clearTimeout(timer);
    }, [search]);
    const query = useInfiniteQuery({
        queryKey: poQueryKeys.customers.lookup(scope, lookupSearch),
        staleTime: 0,
        initialPageParam: 1,
        queryFn: ({ pageParam, signal }) =>
            lookupCustomers({ scope, search: lookupSearch || undefined, page: pageParam, pageSize: 20 }, signal),
        getNextPageParam: (page) => (page.page < page.totalPages ? page.page + 1 : undefined),
        enabled: open,
    });
    const names = [...new Set(query.data?.pages.flatMap((page) => page.items.map((item) => item.name)) || [])];
    function select(name: string | undefined) {
        onChange(name);
        setOpen(false);
    }
    return (
        <Popover isOpen={open} onOpenChange={setOpen}>
            <Popover.Trigger>
                <Button
                    variant="secondary"
                    className="po-filter-control po-filter-customer-trigger"
                    aria-label={t('listFilters.customer')}
                >
                    <span title={value}>{value || t('listFilters.allCustomers')}</span>
                    <ChevronDown size={16} aria-hidden="true" />
                </Button>
            </Popover.Trigger>
            <Popover.Content placement="bottom start" className="po-filter-customer-popover">
                <Popover.Dialog aria-label={t('listFilters.chooseCustomer')}>
                    <label className="po-filter-customer-search">
                        <Search size={16} aria-hidden="true" />
                        <input
                            type="search"
                            aria-label={t('listFilters.searchCustomers')}
                            placeholder={t('listFilters.searchCustomers')}
                            maxLength={200}
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                        />
                    </label>
                    <div className="po-filter-customer-options">
                        <button type="button" aria-pressed={!value} onClick={() => select(undefined)}>
                            {t('listFilters.allCustomers')}
                            {!value && <Check size={15} aria-hidden="true" />}
                        </button>
                        {query.isPending ? (
                            <p role="status">
                                <Spinner size="sm" />
                                {t('listFilters.loadingCustomers')}
                            </p>
                        ) : null}
                        {names.map((name) => (
                            <button type="button" key={name} aria-pressed={name === value} onClick={() => select(name)}>
                                {name}
                                {name === value && <Check size={15} aria-hidden="true" />}
                            </button>
                        ))}
                        {!query.isPending && !query.isError && !names.length && (
                            <p role="status">{t('listFilters.noCustomers')}</p>
                        )}
                        {query.isError && (
                            <div role="alert" className="po-filter-customer-error">
                                <p>{t('listFilters.customerError')}</p>
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    onPress={() =>
                                        void (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch())
                                    }
                                >
                                    {t('listFilters.retry')}
                                </Button>
                            </div>
                        )}
                        {query.hasNextPage && (
                            <Button
                                size="sm"
                                variant="ghost"
                                isDisabled={query.isFetchingNextPage}
                                onPress={() => void query.fetchNextPage()}
                            >
                                {t(
                                    query.isFetchingNextPage
                                        ? 'listFilters.loadingCustomers'
                                        : 'listFilters.moreCustomers',
                                )}
                            </Button>
                        )}
                    </div>
                </Popover.Dialog>
            </Popover.Content>
        </Popover>
    );
}

function FilterFields({
    scope,
    applied,
    onApply,
    onClose,
}: {
    scope: CustomerScope;
    applied: DrawerFilters;
    onApply: (filters: DrawerFilters) => void;
    onClose: () => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const [draft, setDraft] = useState<DrawerFilters>({ ...applied });
    const [error, setError] = useState<'invalidInput' | 'dateRange' | 'amountRange'>();
    function change(key: keyof DrawerFilters, value: string | undefined) {
        setDraft((previous) => ({ ...previous, [key]: value }));
        setError(undefined);
    }
    function apply() {
        const data = Object.fromEntries(
            poFilterKeys.filter((key) => draft[key]?.trim()).map((key) => [key, draft[key]?.trim()]),
        );
        const parsed = poListFiltersSchema.safeParse(data);
        if (!parsed.success) {
            setError('invalidInput');
            return;
        }
        const rangeError = filterRangeError(parsed.data);
        if (rangeError) {
            setError(rangeError);
            return;
        }
        onApply({
            ...Object.fromEntries(poFilterKeys.map((key) => [key, parsed.data[key]])),
            ...(scope === 'requests' ? { status: draft.status, source: draft.source } : {}),
        });
        onClose();
    }
    function clear() {
        onApply({
            ...Object.fromEntries(poFilterKeys.map((key) => [key, undefined])),
            ...(scope === 'requests' ? { status: undefined, source: undefined } : {}),
        });
        onClose();
    }
    return (
        <>
            <Modal.Header className="po-filter-drawer-header">
                <Modal.Heading>{t('listFilters.title')}</Modal.Heading>
                <Modal.CloseTrigger />
            </Modal.Header>
            <Modal.Body className="po-filter-drawer-body">
                <div className="po-filter-field">
                    <span>{t('listFilters.customer')}</span>
                    <CustomerLookup
                        scope={scope}
                        value={draft.customer}
                        onChange={(value) => change('customer', value)}
                    />
                </div>
                <fieldset className="po-filter-fieldset">
                    <legend>{t('listFilters.poDate')}</legend>
                    <div className="po-filter-pair">
                        <FilterDatePicker
                            label={t('listFilters.fromDate')}
                            value={draft.dateFrom}
                            onChange={(value) => change('dateFrom', value)}
                        />
                        <FilterDatePicker
                            label={t('listFilters.toDate')}
                            value={draft.dateTo}
                            onChange={(value) => change('dateTo', value)}
                        />
                    </div>
                </fieldset>
                <fieldset className="po-filter-fieldset">
                    <legend>{t('listFilters.amount')}</legend>
                    <div className="po-filter-pair">
                        <TextField className="po-filter-field">
                            <Label>{t('listFilters.minimum')}</Label>
                            <Input
                                variant="primary"
                                className="po-filter-control"
                                type="text"
                                inputMode="decimal"
                                maxLength={19}
                                placeholder={t('listFilters.noMinimum')}
                                value={draft.minAmount || ''}
                                onChange={(event) => change('minAmount', event.target.value)}
                            />
                        </TextField>
                        <TextField className="po-filter-field">
                            <Label>{t('listFilters.maximum')}</Label>
                            <Input
                                variant="primary"
                                className="po-filter-control"
                                type="text"
                                inputMode="decimal"
                                maxLength={19}
                                placeholder={t('listFilters.noMaximum')}
                                value={draft.maxAmount || ''}
                                onChange={(event) => change('maxAmount', event.target.value)}
                            />
                        </TextField>
                    </div>
                </fieldset>
                {scope === 'requests' && (
                    <div className="po-filter-field">
                        <span>{t('requests.filters.statusLabel')}</span>
                        <RequestStatusFilter status={draft.status} onChange={(status) => change('status', status)} />
                    </div>
                )}
                {scope === 'requests' && (
                    <div className="po-filter-field">
                        <span>Source</span>
                        <Select
                            aria-label="Source"
                            value={draft.source || 'ALL'}
                            onChange={(value) => {
                                const selected = documentSourceSchema.safeParse(value);
                                change('source', selected.success ? selected.data : undefined);
                            }}
                        >
                            <Select.Trigger className="po-filter-control">
                                <Select.Value />
                                <Select.Indicator />
                            </Select.Trigger>
                            <Select.Popover>
                                <ListBox>
                                    {[
                                        ['ALL', 'All Sources'],
                                        ['GMAIL', 'Gmail'],
                                        ['UPLOAD', 'Upload'],
                                        ['CONTACT_FORM', 'Contact Page'],
                                    ].map(([id, label]) => (
                                        <ListBox.Item id={id} key={id} textValue={label}>
                                            <Label>{label}</Label>
                                            <ListBox.ItemIndicator />
                                        </ListBox.Item>
                                    ))}
                                </ListBox>
                            </Select.Popover>
                        </Select>
                    </div>
                )}
                {error && (
                    <p role="alert" className="po-filter-error">
                        {t(`listFilters.errors.${error}`)}
                    </p>
                )}
            </Modal.Body>
            <Modal.Footer className="po-filter-drawer-footer">
                <Button variant="ghost" onPress={clear}>
                    {t('listFilters.clear')}
                </Button>
                <Button variant="secondary" onPress={onClose}>
                    {t('listFilters.cancel')}
                </Button>
                <Button variant="primary" onPress={apply}>
                    {t('listFilters.apply')}
                </Button>
            </Modal.Footer>
        </>
    );
}

export function POListFiltersButton({
    scope,
    filters,
    onApply,
}: {
    scope: CustomerScope;
    filters: DrawerFilters;
    onApply: (filters: DrawerFilters) => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const [open, setOpen] = useState(false);
    const count =
        Number(!!filters.customer) +
        Number(!!(filters.dateFrom || filters.dateTo)) +
        Number(!!(filters.minAmount || filters.maxAmount)) +
        Number(scope === 'requests' && !!filters.status) +
        Number(scope === 'requests' && !!filters.source);
    return (
        <Modal>
            <Button
                size="sm"
                variant="secondary"
                className="po-list-new-order"
                aria-label={count ? t('listFilters.active', { count }) : t('listFilters.title')}
                aria-expanded={open}
                onPress={() => setOpen(true)}
            >
                <ListFilter size={16} aria-hidden="true" />
                {t('listFilters.title')}
                {count > 0 && <span className="po-filter-count">{count}</span>}
            </Button>
            <Modal.Backdrop isOpen={open} onOpenChange={setOpen} className="po-filter-drawer-backdrop" isDismissable>
                <Modal.Container size="sm" placement="center" scroll="inside" className="po-filter-drawer-container">
                    <Modal.Dialog aria-label={t('listFilters.title')} className="po-filter-drawer-dialog">
                        {open && (
                            <FilterFields
                                scope={scope}
                                applied={filters}
                                onApply={onApply}
                                onClose={() => setOpen(false)}
                            />
                        )}
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </Modal>
    );
}
