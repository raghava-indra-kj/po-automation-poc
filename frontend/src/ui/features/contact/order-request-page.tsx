import { useRef, useState } from 'react';
import { Button, Input, Label, ListBox, Select, Spinner, TextArea, TextField } from '@heroui/react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2, ChevronDown, FileCheck2, FileText, RefreshCw, Upload, X } from 'lucide-react';
import { getContactOptions, submitContactOrder } from '@/infra/api/po-automation/contact';
import { ApiError } from '@/infra/api/api-error';
import {
    contactCoreSchema,
    type ContactChoiceKey,
    type ContactFormValues,
    type ContactOptions,
    type ContactReceipt,
} from '@/infra/api/po-automation/contracts/contact';
import { validatePOUpload } from '@/ui/features/requests/upload/upload-file-validation';
import './order-request.css';

const initialValues: ContactFormValues = {
    firstName: '',
    lastName: '',
    businessEmail: '',
    phone: '',
    companyName: '',
    privacyAccepted: false,
};
const coreFields = [
    ['firstName', 'First Name', 'text', 'given-name', 100],
    ['lastName', 'Last Name', 'text', 'family-name', 100],
    ['businessEmail', 'Business Email', 'email', 'email', 320],
    ['phone', 'Phone', 'tel', 'tel', 32],
    ['companyName', 'Company Name', 'text', 'organization', 255],
] as const;

function ChoiceField({
    group,
    groups,
    values,
    disabled,
    custom,
    onChange,
}: {
    group: ContactOptions['groups'][number];
    groups: ContactOptions['groups'];
    values: ContactFormValues;
    disabled: boolean;
    custom: boolean;
    onChange: (key: ContactChoiceKey, value: string | undefined) => void;
}) {
    const parent = groups.find((item) => item.key === group.parentKey);
    const items = group.options.filter((item) => !group.parentKey || item.parentValue === values[group.parentKey]);
    const needsParent = Boolean(group.parentKey && !values[group.parentKey]);
    return (
        <Select
            className="po-contact-field"
            value={group.key === 'product' && custom ? 'CUSTOM' : values[group.key] || 'NONE'}
            isDisabled={disabled || needsParent}
            onChange={(value) => onChange(group.key, value === 'NONE' ? undefined : String(value))}
        >
            <Label>{group.label}</Label>
            <Select.Trigger className="po-contact-control">
                <Select.Value />
                <Select.Indicator />
            </Select.Trigger>
            <Select.Popover className="po-contact-select-popover">
                <ListBox>
                    <ListBox.Item
                        id="NONE"
                        textValue={needsParent ? `Select ${parent?.label} first` : `Select ${group.label}`}
                    >
                        <Label>{needsParent ? `Select ${parent?.label} first` : `Select ${group.label}`}</Label>
                        <ListBox.ItemIndicator />
                    </ListBox.Item>
                    {items.map((item) => (
                        <ListBox.Item key={item.value} id={item.value} textValue={item.label}>
                            <Label>{item.label}</Label>
                            <ListBox.ItemIndicator />
                        </ListBox.Item>
                    ))}
                    {group.key === 'product' && (
                        <ListBox.Item id="CUSTOM" textValue="Product Not Listed">
                            <Label>Product Not Listed</Label>
                            <ListBox.ItemIndicator />
                        </ListBox.Item>
                    )}
                </ListBox>
            </Select.Popover>
        </Select>
    );
}

function OrderRequestForm({
    options,
    onReceipt,
    onRefresh,
}: {
    options: ContactOptions;
    onReceipt: (receipt: ContactReceipt) => void;
    onRefresh: () => void;
}) {
    const [storedValues, setValues] = useState<ContactFormValues>({ ...initialValues });
    const values = { ...storedValues };
    for (const group of options.groups) {
        if (
            values[group.key] &&
            !group.options.some(
                (item) =>
                    item.value === values[group.key] &&
                    (!group.parentKey || item.parentValue === values[group.parentKey]),
            )
        )
            values[group.key] = undefined;
    }
    const [file, setFile] = useState<File | null>(null);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [custom, setCustom] = useState(false);
    const [consentVersion, setConsentVersion] = useState<string | null>(null);
    const privacyAccepted = values.privacyAccepted && consentVersion === options.privacyVersion;
    const [submissionKey, setSubmissionKey] = useState(() => crypto.randomUUID());
    const fileInput = useRef<HTMLInputElement>(null);
    const formRef = useRef<HTMLFormElement>(null);
    const inFlight = useRef(false);
    const mutation = useMutation({
        mutationFn: () =>
            submitContactOrder(
                file!,
                { ...values, privacyAccepted },
                options.version,
                options.privacyVersion,
                submissionKey,
            ),
        onSuccess: onReceipt,
        onSettled: () => {
            inFlight.current = false;
        },
    });
    function change(key: keyof ContactFormValues, value: string | boolean | undefined) {
        setValues((previous) => ({ ...previous, [key]: value }));
        setErrors((previous) => {
            const next = { ...previous };
            delete next[key];
            return next;
        });
        if (mutation.isError) mutation.reset();
    }
    function choose(key: ContactChoiceKey, value: string | undefined) {
        setValues((previous) => {
            const next = { ...previous, [key]: value };
            for (const group of options.groups) if (group.parentKey === key) next[group.key] = undefined;
            if (key === 'product' && value === 'CUSTOM') next.product = undefined;
            if (key === 'product' || key === 'productCategory') next.customProduct = undefined;
            return next;
        });
        if (key === 'product') setCustom(value === 'CUSTOM');
        if (key === 'productCategory')
            setCustom(
                options.groups.find((group) => group.key === key)?.options.find((item) => item.value === value)
                    ?.label === 'Other',
            );
        mutation.reset();
    }
    function receiveFile(candidate?: File) {
        const problem = candidate ? validatePOUpload(candidate, options.maxUploadBytes) : null;
        setFile(problem ? null : (candidate ?? null));
        setErrors((previous) => ({
            ...previous,
            file:
                problem === 'tooLarge'
                    ? `Choose a PDF under ${Math.floor(options.maxUploadBytes / 1024 / 1024)} MB.`
                    : problem
                      ? 'Choose a valid PDF file.'
                      : '',
        }));
        mutation.reset();
    }
    const addressFields = [
        ['streetAddress', 'Street Address', 'address-line1', 500],
        ['city', 'City', 'address-level2', 100],
        ['postcode', 'Postcode', 'postal-code', 12],
    ] as const;
    function field(
        key: keyof ContactFormValues,
        label: string,
        required: boolean,
        type = 'text',
        autoComplete?: string,
        maxLength = 100,
    ) {
        return (
            <TextField
                key={key}
                className={`po-contact-field${key === 'companyName' || key === 'streetAddress' ? ' po-contact-wide' : ''}`}
                isInvalid={!!errors[key]}
            >
                <Label htmlFor={`contact-${key}`}>
                    {label}
                    {required && (
                        <span className="po-contact-required" aria-hidden="true">
                            {' '}
                            *
                        </span>
                    )}
                </Label>
                <Input
                    id={`contact-${key}`}
                    name={key}
                    className="po-contact-control"
                    type={type}
                    autoComplete={autoComplete}
                    maxLength={maxLength}
                    value={String(values[key] ?? '')}
                    aria-required={required}
                    aria-invalid={!!errors[key]}
                    aria-describedby={errors[key] ? `contact-error-${key}` : undefined}
                    onChange={(event) => change(key, event.target.value)}
                />
                {errors[key] && (
                    <span id={`contact-error-${key}`} className="po-contact-field-error">
                        {errors[key]}
                    </span>
                )}
            </TextField>
        );
    }
    const errorText =
        mutation.error instanceof ApiError && mutation.error.code === 'contact.form_changed'
            ? 'The form has been updated. Refresh the form, check the acknowledgement, and try again.'
            : mutation.error instanceof ApiError && mutation.error.status === 429
              ? 'Please wait a minute before submitting another request.'
              : mutation.error instanceof ApiError && mutation.error.code === 'contact.idempotency_conflict'
                ? 'This request was already received with different details. Submit a new request to send another purchase order.'
                : mutation.error instanceof ApiError && mutation.error.status === 422
                  ? 'Check the details and PDF, then try again.'
                  : 'Unable to submit your request. Your details are still here. Please try again.';
    return (
        <form
            ref={formRef}
            className="po-contact-form"
            noValidate
            onSubmit={(event) => {
                event.preventDefault();
                if (mutation.isPending || inFlight.current) return;
                const parsed = contactCoreSchema.safeParse({ ...values, privacyAccepted });
                const next: Record<string, string> = {};
                if (!parsed.success)
                    for (const issue of parsed.error.issues) next[String(issue.path[0])] = issue.message;
                if (!file) next.file = 'Attach your purchase order PDF.';
                setErrors(next);
                if (Object.keys(next).length) {
                    const first = Object.keys(next)[0];
                    (formRef.current?.elements.namedItem(first) as HTMLElement | null)?.focus();
                    return;
                }
                inFlight.current = true;
                mutation.mutate();
            }}
        >
            <fieldset disabled={mutation.isPending}>
                <section className="po-contact-form-section">
                    <h2>Contact Details</h2>
                    <div className="po-contact-grid">
                        {coreFields
                            .slice(0, 4)
                            .map(([key, label, type, autoComplete, max]) =>
                                field(key, label, true, type, autoComplete, max),
                            )}
                    </div>
                </section>
                <section className="po-contact-form-section">
                    <h2>Company</h2>
                    <div className="po-contact-grid">
                        {field('companyName', 'Company Name', true, 'text', 'organization', 255)}
                    </div>
                    <details className="po-contact-disclosure">
                        <summary>
                            Company Address <span>Optional</span>
                            <ChevronDown size={16} aria-hidden="true" />
                        </summary>
                        <div className="po-contact-grid">
                            {addressFields.map(([key, label, autocomplete, max]) =>
                                field(key, label, false, 'text', autocomplete, max),
                            )}
                            <TextField className="po-contact-field">
                                <Label htmlFor="contact-country">Country</Label>
                                <Input id="contact-country" className="po-contact-control" value="India" readOnly />
                            </TextField>
                        </div>
                    </details>
                    <details className="po-contact-disclosure">
                        <summary>
                            Company Details <span>Optional</span>
                            <ChevronDown size={16} aria-hidden="true" />
                        </summary>
                        <div className="po-contact-grid">
                            {options.groups
                                .filter((group) => !group.key.startsWith('product'))
                                .map((group) => (
                                    <ChoiceField
                                        key={group.key}
                                        group={group}
                                        groups={options.groups}
                                        values={values}
                                        disabled={mutation.isPending}
                                        custom={custom}
                                        onChange={choose}
                                    />
                                ))}
                        </div>
                    </details>
                </section>
                <section className="po-contact-form-section">
                    <h2>
                        Purchase Order{' '}
                        <span className="po-contact-required" aria-hidden="true">
                            *
                        </span>
                    </h2>
                    <input
                        ref={fileInput}
                        id="contact-file"
                        name="file"
                        type="file"
                        accept="application/pdf,.pdf"
                        className="po-contact-file-input"
                        aria-label="Purchase Order PDF"
                        aria-describedby="contact-file-help"
                        onChange={(event) => receiveFile(event.target.files?.[0])}
                    />
                    <div className={`po-contact-upload${file ? ' has-file' : ''}${errors.file ? ' is-invalid' : ''}`}>
                        {file ? <FileText size={25} aria-hidden="true" /> : <Upload size={25} aria-hidden="true" />}
                        <div>
                            <strong>{file ? file.name : 'Attach Your Purchase Order'}</strong>
                            <span id="contact-file-help">
                                {file
                                    ? `${Math.ceil(file.size / 1024)} KB · PDF`
                                    : `One PDF, up to ${Math.floor(options.maxUploadBytes / 1024 / 1024)} MB`}
                            </span>
                        </div>
                        {file ? (
                            <Button
                                variant="tertiary"
                                isIconOnly
                                aria-label="Remove PDF"
                                onPress={() => {
                                    receiveFile();
                                    if (fileInput.current) fileInput.current.value = '';
                                }}
                            >
                                <X size={17} aria-hidden="true" />
                            </Button>
                        ) : (
                            <Button variant="secondary" onPress={() => fileInput.current?.click()}>
                                Choose PDF
                            </Button>
                        )}
                    </div>
                    {errors.file && (
                        <p className="po-contact-field-error" role="alert">
                            {errors.file}
                        </p>
                    )}
                    <details className="po-contact-disclosure">
                        <summary>
                            Product Details <span>Optional</span>
                            <ChevronDown size={16} aria-hidden="true" />
                        </summary>
                        <div className="po-contact-grid">
                            {options.groups
                                .filter((group) => group.key.startsWith('product'))
                                .map((group) => (
                                    <ChoiceField
                                        key={group.key}
                                        group={group}
                                        groups={options.groups}
                                        values={values}
                                        disabled={mutation.isPending}
                                        custom={custom}
                                        onChange={choose}
                                    />
                                ))}
                            {custom && field('customProduct', 'Product Name', false, 'text', undefined, 120)}
                            {field('quantity', 'Quantity', false, 'text', undefined, 120)}
                        </div>
                    </details>
                    <TextField className="po-contact-field po-contact-message">
                        <Label htmlFor="contact-message">
                            Message <span className="po-contact-optional">Optional</span>
                        </Label>
                        <TextArea
                            id="contact-message"
                            className="po-contact-control"
                            rows={3}
                            maxLength={10000}
                            value={values.message || ''}
                            onChange={(event) => change('message', event.target.value)}
                        />
                    </TextField>
                </section>
                <div className="po-contact-submit-section">
                    <label className="po-contact-privacy">
                        <input
                            name="privacyAccepted"
                            type="checkbox"
                            checked={privacyAccepted}
                            aria-invalid={!!errors.privacyAccepted}
                            onChange={(event) => {
                                setConsentVersion(options.privacyVersion);
                                change('privacyAccepted', event.target.checked);
                            }}
                        />
                        <span>{options.privacyText}</span>
                    </label>
                    {errors.privacyAccepted && (
                        <p className="po-contact-field-error" role="alert">
                            {errors.privacyAccepted}
                        </p>
                    )}
                    {mutation.isError && (
                        <div className="po-contact-error" role="alert">
                            {errorText}
                            {mutation.error instanceof ApiError && mutation.error.code === 'contact.form_changed' && (
                                <Button
                                    variant="secondary"
                                    onPress={() => {
                                        onRefresh();
                                        mutation.reset();
                                    }}
                                >
                                    Refresh Form
                                </Button>
                            )}
                            {mutation.error instanceof ApiError &&
                                mutation.error.code === 'contact.idempotency_conflict' && (
                                    <Button
                                        variant="secondary"
                                        onPress={() => {
                                            setSubmissionKey(crypto.randomUUID());
                                            mutation.reset();
                                        }}
                                    >
                                        Start New Request
                                    </Button>
                                )}
                        </div>
                    )}
                    <div className="po-contact-submit-row">
                        <span>Your order will be reviewed after submission.</span>
                        <Button
                            type="submit"
                            variant="primary"
                            isPending={mutation.isPending}
                            isDisabled={mutation.isPending}
                        >
                            {mutation.isPending && <Spinner size="sm" />}
                            {mutation.isPending ? 'Submitting…' : 'Submit Request'}
                        </Button>
                    </div>
                </div>
            </fieldset>
        </form>
    );
}

export default function OrderRequestPage() {
    const options = useQuery({ queryKey: ['contact-form', 'options'], queryFn: getContactOptions, staleTime: 60_000 });
    const [receipt, setReceipt] = useState<ContactReceipt | null>(null);
    return (
        <div className="po-contact-page">
            <header className="po-contact-header">
                <div>
                    <span className="po-contact-brand-icon">
                        <FileCheck2 size={22} aria-hidden="true" />
                    </span>
                    <strong>{options.data?.supplierName || 'Order Requests'}</strong>
                </div>
                <span>Order Requests</span>
            </header>
            <main className="po-contact-main">
                {receipt ? (
                    <section className="po-contact-receipt" aria-labelledby="contact-success-title">
                        <span className="po-contact-success-icon">
                            <CheckCircle2 size={34} aria-hidden="true" />
                        </span>
                        <h1 id="contact-success-title">Request Submitted</h1>
                        <p>Your purchase order has been received for review.</p>
                        <div className="po-contact-reference">
                            <span>Request Reference</span>
                            <strong>{receipt.requestReference}</strong>
                        </div>
                        <Button
                            variant="primary"
                            onPress={() => {
                                setReceipt(null);
                                window.scrollTo({ top: 0 });
                            }}
                        >
                            Submit Another Request
                        </Button>
                    </section>
                ) : (
                    <>
                        <div className="po-contact-intro">
                            <h1>Order Request</h1>
                            <p>Share your contact details and purchase order for review.</p>
                        </div>
                        {options.isPending ? (
                            <div className="po-contact-state" role="status">
                                <Spinner />
                                Loading Form…
                            </div>
                        ) : options.isError ? (
                            <div className="po-contact-state" role="alert">
                                <p>Unable to Load the Form</p>
                                <Button variant="secondary" onPress={() => void options.refetch()}>
                                    <RefreshCw size={16} aria-hidden="true" />
                                    Try Again
                                </Button>
                            </div>
                        ) : options.data?.available ? (
                            <OrderRequestForm
                                options={options.data}
                                onRefresh={() => void options.refetch()}
                                onReceipt={(result) => {
                                    setReceipt(result);
                                    window.scrollTo({ top: 0 });
                                }}
                            />
                        ) : (
                            <div className="po-contact-state" role="status">
                                <h2>Order Requests Are Temporarily Unavailable</h2>
                                <Button variant="secondary" onPress={() => void options.refetch()}>
                                    Try Again
                                </Button>
                            </div>
                        )}
                    </>
                )}
            </main>
            <footer className="po-contact-footer">
                {options.data?.supplierName || 'PO Automation'} · Order Requests
            </footer>
        </div>
    );
}
