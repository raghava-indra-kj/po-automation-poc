import { Button, Calendar, DateField, DatePicker, FieldError, Label } from '@heroui/react';
import { parseDate, type CalendarDate } from '@internationalized/date';
import { useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { formatCalendarDate } from '@/core/date-time/format';
import { calendarDateSchema } from '@/core/date-time/schemas';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { ReviewField } from '../../requests/review/review-field';

const minDate = parseDate('0001-01-01');
const maxDate = parseDate('9999-12-31');

export function DeliveryArrivalField({
    path,
    value,
    onChange,
    error,
    isReadOnly,
    displayValue,
    fromPurchaseOrder,
    availablePoDate,
}: {
    path: string;
    value: string | null;
    onChange: (date: string | null) => void;
    error?: string;
    isReadOnly: boolean;
    displayValue: boolean;
    fromPurchaseOrder: boolean;
    availablePoDate: CalendarDate | null;
}) {
    const { t } = useTranslation(commonNamespace);
    const id = useId();
    const field = useRef<HTMLDivElement>(null);
    const label = t('deliveryPlanning.plannedArrival');
    const hintId = `${id}-hint`;
    const errorId = `${id}-error`;
    const poDate = availablePoDate?.toString();
    return (
        <div className="po-delivery-arrival" ref={field}>
            {displayValue ? (
                <ReviewField
                    label={label}
                    path={path}
                    kind="date"
                    value={value}
                    onChange={onChange}
                    isReadOnly
                    displayValue
                />
            ) : (
                <DatePicker
                    className="po-review-field"
                    name={path}
                    value={value ? parseDate(value) : null}
                    onChange={(date) => onChange(date?.toString() ?? null)}
                    placeholderValue={availablePoDate ?? undefined}
                    minValue={minDate}
                    maxValue={maxDate}
                    granularity="day"
                    shouldForceLeadingZeros
                    shouldCloseOnSelect
                    isReadOnly={isReadOnly}
                    isRequired
                    isInvalid={Boolean(error)}
                    validationBehavior="aria"
                    aria-describedby={
                        [error && errorId, fromPurchaseOrder && hintId].filter(Boolean).join(' ') || undefined
                    }
                >
                    <Label className="po-review-field-label">{label}</Label>
                    <DateField.Group
                        variant="secondary"
                        className="po-review-field-control po-delivery-arrival-control"
                    >
                        <DateField.InputContainer>
                            <DateField.Input>{(segment) => <DateField.Segment segment={segment} />}</DateField.Input>
                        </DateField.InputContainer>
                        <DateField.Suffix>
                            <DatePicker.Trigger
                                aria-label={t('deliveryPlanning.arrival.openCalendar')}
                                isDisabled={isReadOnly}
                            >
                                <DatePicker.TriggerIndicator />
                            </DatePicker.Trigger>
                        </DateField.Suffix>
                    </DateField.Group>
                    {error && (
                        <FieldError id={errorId} className="po-review-field-error-description">
                            {error}
                        </FieldError>
                    )}
                    <DatePicker.Popover placement="bottom start" aria-label={t('deliveryPlanning.arrival.calendar')}>
                        <Calendar aria-label={t('deliveryPlanning.arrival.calendar')} firstDayOfWeek="mon">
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
            )}
            {fromPurchaseOrder && (
                <p id={hintId} className="po-delivery-field-hint">
                    {t('deliveryPlanning.arrival.fromPurchaseOrder')}
                </p>
            )}
            {poDate && !displayValue && (
                <div className="po-delivery-date-shortcut">
                    <span id={hintId} className="po-delivery-field-hint">
                        {t('deliveryPlanning.arrival.purchaseOrderDate', {
                            date: formatCalendarDate(calendarDateSchema.parse(poDate)),
                        })}
                    </span>
                    <Button
                        size="sm"
                        variant="tertiary"
                        aria-describedby={hintId}
                        isDisabled={isReadOnly}
                        onPress={() => {
                            onChange(poDate);
                            field.current?.querySelector<HTMLElement>('[role="spinbutton"]')?.focus();
                        }}
                    >
                        {t('deliveryPlanning.arrival.usePurchaseOrder')}
                    </Button>
                </div>
            )}
        </div>
    );
}
