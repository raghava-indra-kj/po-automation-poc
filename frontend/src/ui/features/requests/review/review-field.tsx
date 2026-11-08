import { Calendar, DateField, DatePicker, FieldError, Input, Label, TextArea, TextField, Tooltip } from '@heroui/react';
import { Info } from 'lucide-react';
import { parseDate } from '@internationalized/date';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { formatCalendarDate } from '@/core/date-time/format';
import { calendarDateSchema } from '@/core/date-time/schemas';
import { formatINRAmount } from '@/core/formatting/currency';
import { Money } from '@/ui/components/money';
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
    deliveryInstructions: 'deliveryInstructions',
    paymentTerms: 'paymentTerms',
    notes: 'notes',
    description: 'description',
    productCode: 'productCode',
    hsnCode: 'hsnCode',
    quantity: 'quantity',
    uom: 'uom',
    unitPrice: 'unitPrice',
    taxRate: 'taxRate',
} as const;

/** Fields where the expected format is worth explaining; the others are clear from their label. */
const helpKeys = {
    taxRate: 'taxRate',
    uom: 'uom',
    unitPrice: 'unitPrice',
    hsnCode: 'hsnCode',
    quantity: 'quantity',
    deliveryInstructions: 'deliveryInstructions',
    paymentTerms: 'paymentTerms',
} as const;

type ReviewFieldProps = {
    label: string;
    path: string;
    value: string | null;
    onChange: (next: string | null) => void;
    isReadOnly: boolean;
    displayValue?: boolean;
    /** `total` is a read-only money total shown with smaller paise. */
    kind?: 'text' | 'date' | 'decimal' | 'money' | 'total' | 'multiline';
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
                    {value ? (
                        kind === 'date' ? (
                            formatCalendarDate(calendarDateSchema.parse(value))
                        ) : kind === 'total' ? (
                            <Money value={value} />
                        ) : kind === 'money' ? (
                            formatINRAmount(value, maximumFractionDigits)
                        ) : kind === 'decimal' ? (
                            trimDecimal(value)
                        ) : (
                            value
                        )
                    ) : (
                        t('review.validation.notProvided')
                    )}
                </div>
            </div>
        );
    }

    const helpKey = helpKeys[placeholderPath as keyof typeof helpKeys];
    const examples = helpKey ? t(`review.help.${helpKey}.examples`, { returnObjects: true }) : [];
    const labelElement = (
        <Label htmlFor={kind === 'date' ? undefined : inputId} className="po-review-field-label">
            {label}
        </Label>
    );
    const fieldLabel = helpKey ? (
        <span className="po-review-field-label-row">
            {labelElement}
            <Tooltip delay={200}>
                <Tooltip.Trigger>
                    <button
                        type="button"
                        className="po-review-field-help"
                        aria-label={t('review.help.label', { field: label })}
                    >
                        <Info size={13} aria-hidden="true" />
                    </button>
                </Tooltip.Trigger>
                <Tooltip.Content className="po-review-field-help-content">
                    <p>{t(`review.help.${helpKey}.intro`)}</p>
                    <p>{t('review.help.forExample')}</p>
                    <ul>
                        {examples.map((example) => (
                            <li key={example}>{example}</li>
                        ))}
                    </ul>
                </Tooltip.Content>
            </Tooltip>
        </span>
    ) : (
        labelElement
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
