import { FieldError, Input, Label, TextArea, TextField } from '@heroui/react';
import { AlertCircle, AlertTriangle } from 'lucide-react';
import { useId } from 'react';
import { cn } from '@/ui/core/cn';
import { nullableInput } from './review-draft';

type ReviewFieldProps = {
    label: string;
    path: string;
    value: string | null;
    onChange: (next: string | null) => void;
    isReadOnly: boolean;
    kind?: 'text' | 'date' | 'decimal' | 'multiline';
    placeholder?: string;
    maxLength?: number;
    warning?: string;
    error?: string;
    required?: boolean;
    className?: string;
};

/** HeroUI v3's composable TextField, with field-specific extraction/validation feedback. */
export function ReviewField({
    label,
    path,
    value,
    onChange,
    isReadOnly,
    kind = 'text',
    placeholder,
    maxLength,
    warning,
    error,
    required,
    className,
}: ReviewFieldProps) {
    const inputId = useId();
    const warningId = `${inputId}-warning`;
    const isMultiline = kind === 'multiline';

    return (
        <TextField
            name={path}
            className={cn('po-review-field', className)}
            isReadOnly={isReadOnly}
            isInvalid={Boolean(error)}
        >
            <Label htmlFor={inputId} className="po-review-field-label">
                {label}
                {required && (
                    <span className="po-review-required" aria-label="required">
                        {' '}
                        *
                    </span>
                )}
            </Label>
            {isMultiline ? (
                <TextArea
                    id={inputId}
                    aria-describedby={warning ? warningId : undefined}
                    variant="secondary"
                    className="po-review-field-control po-review-field-textarea"
                    placeholder={placeholder}
                    value={value ?? ''}
                    rows={3}
                    maxLength={maxLength}
                    readOnly={isReadOnly}
                    onChange={(event) => onChange(nullableInput(event.target.value))}
                />
            ) : (
                <Input
                    id={inputId}
                    aria-describedby={warning ? warningId : undefined}
                    variant="secondary"
                    className="po-review-field-control"
                    type={kind === 'date' ? 'date' : 'text'}
                    inputMode={kind === 'decimal' ? 'decimal' : undefined}
                    placeholder={placeholder}
                    value={value ?? ''}
                    maxLength={maxLength}
                    readOnly={isReadOnly}
                    onChange={(event) => onChange(nullableInput(event.target.value))}
                />
            )}
            {error && (
                <FieldError className="po-review-field-error">
                    <AlertCircle size={13} aria-hidden="true" />
                    {error}
                </FieldError>
            )}
            {warning && !error && (
                <p id={warningId} className="po-review-field-warning">
                    <AlertTriangle size={13} aria-hidden="true" />
                    {warning}
                </p>
            )}
        </TextField>
    );
}
