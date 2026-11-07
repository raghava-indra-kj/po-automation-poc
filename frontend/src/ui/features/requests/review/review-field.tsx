import { Calendar, DateField, DatePicker, FieldError, Input, Label, TextArea, TextField } from '@heroui/react';
import { parseDate } from '@internationalized/date';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { formatCalendarDate } from '@/core/date-time/format';
import { calendarDateSchema } from '@/core/date-time/schemas';
import { formatINRAmount } from '@/core/formatting/currency';
import { trimDecimal } from '@/core/formatting/decimal';
import { cn } from '@/ui/core/cn';
import { nullableInput } from './review-draft';

const placeholderKeys = {
    poNumber: 'poNumber',
    'buyer.name': 'customerName',
    'buyer.gstin': 'customerGstin',
    'buyer.address': 'customerAddress',
    'supplier.name': 'supplierName',
    'supplier.gstin': 'supplierGstin',
    'supplier.address': 'supplierAddress',
    'billTo.name': 'billingName',
    'billTo.address': 'billingAddress',
    'shipTo.name': 'shippingName',
    'shipTo.address': 'shippingAddress',
    'totals.subtotal': 'subtotal',
    'totals.discountAmount': 'discountAmount',
    'totals.taxRate': 'taxRate',
    'totals.taxAmount': 'taxAmount',
    'totals.grandTotal': 'grandTotal',
    deliveryInstructions: 'deliveryInstructions',
    paymentTerms: 'paymentTerms',
    notes: 'notes',
    description: 'description',
    productCode: 'productCode',
    hsnCode: 'hsnCode',
    quantity: 'quantity',
    uom: 'uom',
    packSize: 'packSize',
    unitPrice: 'unitPrice',
    taxRate: 'taxRate',
    lineAmount: 'lineAmount',
} as const;

type ReviewFieldProps = {
    label: string;
    path: string;
    value: string | null;
    onChange: (next: string | null) => void;
    isReadOnly: boolean;
    displayValue?: boolean;
    kind?: 'text' | 'date' | 'decimal' | 'money' | 'multiline';
    maximumFractionDigits?: 2 | 4;
    placeholder?: string;
    maxLength?: number;
    error?: string;
    required?: boolean;
    className?: string;
};

/** Validation descriptions remain accessible without changing the field layout. */
export function ReviewField({
    label,
    path,
    value,
    onChange,
    isReadOnly,
    displayValue = false,
    kind = 'text',
    maximumFractionDigits,
    placeholder,
    maxLength,
    error,
    required,
    className,
}: ReviewFieldProps) {
    const { t } = useTranslation(commonNamespace);
    const inputId = useId();
    const errorId = `${inputId}-error`;
    const isMultiline = kind === 'multiline';
    const placeholderPath = path.replace(/^items\[\d+\]\./, '');
    const placeholderKey = placeholderKeys[placeholderPath as keyof typeof placeholderKeys];
    const fieldPlaceholder = placeholder ?? (placeholderKey ? t(`review.placeholders.${placeholderKey}`) : undefined);

    if (displayValue) {
        return (
            <div
                className={cn('po-review-field po-review-field-readonly', className)}
                data-review-path={path}
                tabIndex={-1}
            >
                <span id={inputId} className="po-review-field-label">
                    {label}
                </span>
                <div className="po-review-field-value" aria-labelledby={inputId}>
                    {value
                        ? kind === 'date'
                            ? formatCalendarDate(calendarDateSchema.parse(value))
                            : kind === 'money'
                              ? formatINRAmount(value, maximumFractionDigits)
                              : kind === 'decimal'
                                ? trimDecimal(value)
                                : value
                        : t('review.validation.notProvided')}
                </div>
            </div>
        );
    }

    const fieldLabel = (
        <Label htmlFor={kind === 'date' ? undefined : inputId} className="po-review-field-label">
            {label}
        </Label>
    );
    const feedback = error ? (
        <FieldError id={errorId} className="po-review-field-error-description">
            {error}
        </FieldError>
    ) : null;

    if (kind === 'date') {
        const validDate = calendarDateSchema.safeParse(value);
        return (
            <DatePicker
                name={path}
                className={cn('po-review-field', className)}
                data-review-path={path}
                value={validDate.success ? parseDate(validDate.data) : null}
                onChange={(date) => onChange(date?.toString() ?? null)}
                granularity="day"
                shouldForceLeadingZeros
                minValue={parseDate('0001-01-01')}
                maxValue={parseDate('9999-12-31')}
                isRequired={required}
                isReadOnly={isReadOnly}
                isInvalid={Boolean(error)}
                validationBehavior="aria"
                aria-describedby={error ? errorId : undefined}
            >
                {fieldLabel}
                <DateField.Group variant="secondary" className="po-review-field-control">
                    <DateField.Input>{(segment) => <DateField.Segment segment={segment} />}</DateField.Input>
                    <DateField.Suffix>
                        <DatePicker.Trigger aria-label={t('review.chooseDate', { field: label })}>
                            <DatePicker.TriggerIndicator />
                        </DatePicker.Trigger>
                    </DateField.Suffix>
                </DateField.Group>
                {feedback}
                <DatePicker.Popover aria-label={t('review.chooseDate', { field: label })}>
                    <Calendar
                        aria-label={label}
                        firstDayOfWeek="mon"
                        minValue={parseDate('0001-01-01')}
                        maxValue={parseDate('9999-12-31')}
                    >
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

    return (
        <TextField
            name={path}
            className={cn('po-review-field', className)}
            data-review-path={path}
            isReadOnly={isReadOnly}
            isRequired={required}
            isInvalid={Boolean(error)}
            validationBehavior="aria"
        >
            {fieldLabel}
            {isMultiline ? (
                <TextArea
                    id={inputId}
                    aria-describedby={error ? errorId : undefined}
                    variant="secondary"
                    className="po-review-field-control po-review-field-textarea"
                    placeholder={fieldPlaceholder}
                    value={value ?? ''}
                    rows={3}
                    maxLength={maxLength}
                    readOnly={isReadOnly}
                    onChange={(event) => onChange(nullableInput(event.target.value))}
                />
            ) : (
                <Input
                    id={inputId}
                    aria-describedby={error ? errorId : undefined}
                    variant="secondary"
                    className="po-review-field-control"
                    type="text"
                    inputMode={kind === 'decimal' || kind === 'money' ? 'decimal' : undefined}
                    placeholder={fieldPlaceholder}
                    value={value ?? ''}
                    maxLength={maxLength}
                    readOnly={isReadOnly}
                    onChange={(event) => onChange(nullableInput(event.target.value))}
                />
            )}
            {feedback}
        </TextField>
    );
}
