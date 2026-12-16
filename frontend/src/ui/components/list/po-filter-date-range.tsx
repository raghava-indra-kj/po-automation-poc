import { useCallback, useEffect, useRef, useState, type ComponentProps } from 'react';
import { Button, DateField, DateRangePicker, Label, RangeCalendar } from '@heroui/react';
import { getLocalTimeZone, parseDate, toCalendarDate, today, type DateValue } from '@internationalized/date';
import { CalendarDays, Check, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';
import type { POListFilters } from '@/infra/api/po-automation/contracts/list-filters';
import { datePresetKeys, getDatePreset } from './po-date-presets';

type Dates = Pick<POListFilters, 'dateFrom' | 'dateTo'>;
const minDate = parseDate('0001-01-01');
const maxDate = parseDate('9999-12-31');

function RangeValidity({ valid, onChange }: { valid: boolean; onChange?: (valid: boolean) => void }) {
    useEffect(() => onChange?.(valid), [valid, onChange]);
    return null;
}

function FilterDateSegment({
    segment,
    part,
    onComplete,
}: {
    segment: ComponentProps<typeof DateField.Segment>['segment'];
    part: 'start' | 'end';
    onComplete: (key: string, complete: boolean) => void;
}) {
    useEffect(() => {
        if (segment.isEditable) onComplete(`${part}-${segment.type}`, !segment.isPlaceholder);
    }, [part, segment.type, segment.isEditable, segment.isPlaceholder, onComplete]);
    return <DateField.Segment segment={segment} />;
}

export function POFilterDateRange({
    dates,
    onChange,
    onValidityChange,
    inline = false,
}: {
    dates: Dates;
    onChange: (dates: Dates) => void;
    onValidityChange?: (valid: boolean) => void;
    inline?: boolean;
}) {
    const { t, i18n } = useTranslation(commonNamespace);
    const [range, setRange] = useState(
        dates.dateFrom && dates.dateTo ? { start: parseDate(dates.dateFrom), end: parseDate(dates.dateTo) } : null,
    );
    const [reset, setReset] = useState(0);
    const [calendarOpen, setCalendarOpen] = useState(false);
    const customRangeRef = useRef<HTMLDivElement>(null);
    const [segments, setSegments] = useState<Record<string, boolean>>({});
    const reportSegment = useCallback((key: string, complete: boolean) => {
        setSegments((previous) => (previous[key] === complete ? previous : { ...previous, [key]: complete }));
    }, []);
    const completeSegments = Object.values(segments);
    const hasInput = completeSegments.some(Boolean);
    const complete = completeSegments.length > 0 && completeSegments.every(Boolean);
    const current = today(getLocalTimeZone());
    const presets = datePresetKeys.map((key) => ({ key, range: getDatePreset(key, current) }));
    const selectedPreset = presets.find(
        (preset) => range?.start.compare(preset.range.start) === 0 && range?.end.compare(preset.range.end) === 0,
    )?.key;
    const formatter = new Intl.DateTimeFormat(i18n.resolvedLanguage === 'en' ? 'en-GB' : i18n.resolvedLanguage, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
    });
    const summary = !inline
        ? ''
        : dates.dateFrom && dates.dateTo
          ? formatter.formatRange(parseDate(dates.dateFrom).toDate('UTC'), parseDate(dates.dateTo).toDate('UTC'))
          : dates.dateFrom
            ? t('listFilters.datesFrom', { date: formatter.format(parseDate(dates.dateFrom).toDate('UTC')) })
            : dates.dateTo
              ? t('listFilters.datesTo', { date: formatter.format(parseDate(dates.dateTo).toDate('UTC')) })
              : t('listFilters.allDates');
    function selectRange(next: { start: DateValue; end: DateValue }) {
        const selected = { start: toCalendarDate(next.start), end: toCalendarDate(next.end) };
        setRange(selected);
        onChange({ dateFrom: selected.start.toString(), dateTo: selected.end.toString() });
        setCalendarOpen(false);
    }
    function clearDates() {
        setCalendarOpen(false);
        setRange(null);
        setSegments({});
        setReset((previous) => previous + 1);
        onChange({ dateFrom: undefined, dateTo: undefined });
    }
    const clearButton = (dates.dateFrom || dates.dateTo || range) && (
        <button
            type="button"
            className="po-filter-date-clear"
            aria-label={t('listFilters.clearDate')}
            onClick={clearDates}
        >
            <X size={14} aria-hidden="true" />
        </button>
    );
    const dateInputs = (
        <DateField.Group variant="primary" className="po-filter-control po-filter-date-control">
            <DateField.InputContainer>
                <DateField.Input slot="start">
                    {(segment) => <FilterDateSegment segment={segment} part="start" onComplete={reportSegment} />}
                </DateField.Input>
                <DateRangePicker.RangeSeparator />
                <DateField.Input slot="end">
                    {(segment) => <FilterDateSegment segment={segment} part="end" onComplete={reportSegment} />}
                </DateField.Input>
            </DateField.InputContainer>
            {!inline && (
                <DateField.Suffix>
                    {clearButton}
                    <DateRangePicker.Trigger aria-label={t('listFilters.chooseDates')}>
                        <DateRangePicker.TriggerIndicator />
                    </DateRangePicker.Trigger>
                </DateField.Suffix>
            )}
        </DateField.Group>
    );
    const calendar = (
        <RangeCalendar
            aria-label={t('listFilters.chooseDates')}
            minValue={minDate}
            maxValue={maxDate}
            firstDayOfWeek="mon"
            onChange={inline ? selectRange : undefined}
        >
            <RangeCalendar.Header>
                <RangeCalendar.Heading />
                <RangeCalendar.NavButton slot="previous" />
                <RangeCalendar.NavButton slot="next" />
            </RangeCalendar.Header>
            <RangeCalendar.Grid>
                <RangeCalendar.GridHeader>
                    {(day) => <RangeCalendar.HeaderCell>{day}</RangeCalendar.HeaderCell>}
                </RangeCalendar.GridHeader>
                <RangeCalendar.GridBody>{(date) => <RangeCalendar.Cell date={date} />}</RangeCalendar.GridBody>
            </RangeCalendar.Grid>
        </RangeCalendar>
    );
    return (
        <DateRangePicker
            key={reset}
            className="po-filter-field po-filter-date-picker"
            aria-label={inline ? t('listFilters.poDate') : undefined}
            value={range}
            isOpen={calendarOpen}
            shouldCloseOnSelect={!inline}
            onOpenChange={(open) => {
                if (inline) {
                    setRange(
                        dates.dateFrom && dates.dateTo
                            ? { start: parseDate(dates.dateFrom), end: parseDate(dates.dateTo) }
                            : null,
                    );
                }
                setCalendarOpen(open);
            }}
            onChange={(next) => {
                setRange(next);
                // Incomplete edits remain local; clearing the filter is an explicit action.
                if (next && !inline) {
                    onChange({ dateFrom: next.start.toString(), dateTo: next.end.toString() });
                }
            }}
            minValue={minDate}
            maxValue={maxDate}
            granularity="day"
            shouldForceLeadingZeros
            validationBehavior="aria"
        >
            {({ state }) => (
                <>
                    <RangeValidity
                        valid={
                            !state.isInvalid &&
                            ((!hasInput && !state.value?.start && !state.value?.end) ||
                                (complete && !!(state.value?.start && state.value?.end)))
                        }
                        onChange={onValidityChange}
                    />
                    {inline ? (
                        <DateField.Group variant="primary" className="po-filter-control po-filter-date-summary">
                            <DateRangePicker.Trigger
                                className="po-filter-date-summary-trigger"
                                aria-label={`${t('listFilters.chooseDates')}: ${summary}`}
                            >
                                <span className="po-filter-date-label">{t('listFilters.poDate')}</span>
                                <span aria-hidden="true">·</span>
                                <span className="po-filter-date-value" title={summary}>
                                    {summary}
                                </span>
                                <CalendarDays size={16} aria-hidden="true" />
                            </DateRangePicker.Trigger>
                            {clearButton}
                        </DateField.Group>
                    ) : (
                        <>
                            <Label>{t('listFilters.poDate')}</Label>
                            {dateInputs}
                        </>
                    )}
                    {!!dates.dateFrom !== !!dates.dateTo && !inline && (
                        <span className="po-filter-date-bound">
                            {dates.dateFrom
                                ? `${t('listFilters.fromDate')}: ${dates.dateFrom}`
                                : `${t('listFilters.toDate')}: ${dates.dateTo}`}
                        </span>
                    )}
                    <DateRangePicker.Popover
                        placement="bottom end"
                        className="po-filter-date-popover"
                        aria-label={t('listFilters.chooseDates')}
                    >
                        <div className="po-filter-date-popover-heading">
                            <strong>{t('listFilters.poDate')}</strong>
                            <p>{t('listFilters.poDateHelp')}</p>
                        </div>
                        <div className="po-filter-date-popover-body">
                            <div
                                className="po-filter-date-presets"
                                role="group"
                                aria-label={t('listFilters.datePresets.label')}
                            >
                                {presets.map((preset) => (
                                    <button
                                        type="button"
                                        key={preset.key}
                                        aria-pressed={selectedPreset === preset.key}
                                        onClick={() => selectRange(preset.range)}
                                    >
                                        {t(`listFilters.datePresets.${preset.key}`)}
                                        {selectedPreset === preset.key && <Check size={14} aria-hidden="true" />}
                                    </button>
                                ))}
                                <button
                                    type="button"
                                    onClick={() => {
                                        customRangeRef.current
                                            ?.querySelector<HTMLElement>(
                                                inline ? '[role="spinbutton"]' : '[role="button"][tabindex="0"]',
                                            )
                                            ?.focus();
                                    }}
                                >
                                    {t('listFilters.datePresets.custom')}
                                </button>
                                <button type="button" className="po-filter-date-preset-clear" onClick={clearDates}>
                                    {t('listFilters.datePresets.clear')}
                                </button>
                            </div>
                            <div className="po-filter-date-calendar" ref={customRangeRef}>
                                {inline ? (
                                    // The editable fields need their own focus scope inside the popup.
                                    <DateRangePicker
                                        slot={null}
                                        aria-label={t('listFilters.poDate')}
                                        className="po-filter-custom-range"
                                        value={range}
                                        onChange={setRange}
                                        minValue={minDate}
                                        maxValue={maxDate}
                                        granularity="day"
                                        shouldForceLeadingZeros
                                        validationBehavior="aria"
                                    >
                                        {({ state: customState }) => (
                                            <>
                                                {dateInputs}
                                                {calendar}
                                                <Button
                                                    slot={null}
                                                    size="sm"
                                                    variant="primary"
                                                    className="po-filter-date-apply"
                                                    isDisabled={!complete || customState.isInvalid || !range}
                                                    onPress={() => {
                                                        if (range && complete && !customState.isInvalid)
                                                            selectRange(range);
                                                    }}
                                                >
                                                    {t('listFilters.applyDates')}
                                                </Button>
                                            </>
                                        )}
                                    </DateRangePicker>
                                ) : (
                                    calendar
                                )}
                            </div>
                        </div>
                    </DateRangePicker.Popover>
                </>
            )}
        </DateRangePicker>
    );
}
