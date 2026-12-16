import { useRef, useState } from 'react';
import { Button, Input, Label, Spinner, TextArea, TextField } from '@heroui/react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2, FileCheck2, FileText, RefreshCw, Upload, X } from 'lucide-react';
import { getContactConfig, submitContactOrder } from '@/infra/api/po-automation/contact';
import { ApiError } from '@/infra/api/api-error';
import {
    contactCoreSchema,
    type ContactFormValues,
    type ContactConfig,
    type ContactReceipt,
} from '@/infra/api/po-automation/contracts/contact';
import { PO_UPLOAD_ACCEPT, validatePOUpload } from '@/ui/features/requests/upload/upload-file-validation';
import './order-request.css';

const initialValues: ContactFormValues = { firstName: '', lastName: '', email: '', phone: '', companyName: '' };
const coreFields = [
    ['firstName', 'First Name', 'text', 'given-name', 100],
    ['lastName', 'Last Name', 'text', 'family-name', 100],
    ['email', 'Email', 'email', 'email', 320],
    ['phone', 'Phone', 'tel', 'tel', 32],
    ['companyName', 'Company Name', 'text', 'organization', 255],
] as const;

function OrderRequestForm({
    options,
    onReceipt,
}: {
    options: ContactConfig;
    onReceipt: (receipt: ContactReceipt) => void;
}) {
    const [values, setValues] = useState<ContactFormValues>({ ...initialValues });
    const [file, setFile] = useState<File | null>(null);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [submissionKey, setSubmissionKey] = useState(() => crypto.randomUUID());
    const fileInput = useRef<HTMLInputElement>(null);
    const formRef = useRef<HTMLFormElement>(null);
    const inFlight = useRef(false);
    const mutation = useMutation({
        mutationFn: () => submitContactOrder(file!, values, submissionKey),
        onSuccess: onReceipt,
        onSettled: () => {
            inFlight.current = false;
        },
    });
    function change(key: keyof ContactFormValues, value: string | undefined) {
        setValues((previous) => ({ ...previous, [key]: value }));
        setErrors((previous) => {
            const next = { ...previous };
            delete next[key];
            return next;
        });
        if (mutation.isError) mutation.reset();
    }
    function receiveFile(candidate?: File) {
        const problem = candidate ? validatePOUpload(candidate, options.maxUploadBytes) : null;
        setFile(problem ? null : (candidate ?? null));
        setErrors((previous) => ({
            ...previous,
            file:
                problem === 'tooLarge'
                    ? `Choose a file under ${Math.floor(options.maxUploadBytes / 1024 / 1024)} MB.`
                    : problem
                      ? 'Choose a valid PDF, Word (.docx), or Excel (.xlsx) file.'
                      : '',
        }));
        mutation.reset();
    }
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
                className={`po-contact-field${key === 'companyName' ? ' po-contact-wide' : ''}`}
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
        mutation.error instanceof ApiError && mutation.error.status === 429
            ? 'Please wait a minute before submitting another request.'
            : mutation.error instanceof ApiError && mutation.error.code === 'contact.idempotency_conflict'
              ? 'This request was already received with different details. Submit a new request to send another purchase order.'
              : mutation.error instanceof ApiError && mutation.error.status === 422
                ? 'Check the details and file, then try again.'
                : 'Unable to submit your request. Your details are still here. Please try again.';
    return (
        <form
            ref={formRef}
            className="po-contact-form"
            noValidate
            onSubmit={(event) => {
                event.preventDefault();
                if (mutation.isPending || inFlight.current) return;
                const parsed = contactCoreSchema.safeParse(values);
                const next: Record<string, string> = {};
                if (!parsed.success)
                    for (const issue of parsed.error.issues) next[String(issue.path[0])] = issue.message;
                if (!file) next.file = 'Attach your purchase order file.';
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
                        {coreFields.map(([key, label, type, autoComplete, max]) =>
                            field(key, label, true, type, autoComplete, max),
                        )}
                    </div>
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
                        accept={PO_UPLOAD_ACCEPT}
                        className="po-contact-file-input"
                        aria-label="Purchase order file"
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
                                    : `PDF · Up to ${Math.floor(options.maxUploadBytes / 1024 / 1024)} MB`}
                            </span>
                        </div>
                        {file ? (
                            <Button
                                variant="tertiary"
                                isIconOnly
                                aria-label="Remove file"
                                onPress={() => {
                                    receiveFile();
                                    if (fileInput.current) fileInput.current.value = '';
                                }}
                            >
                                <X size={17} aria-hidden="true" />
                            </Button>
                        ) : (
                            <Button variant="secondary" onPress={() => fileInput.current?.click()}>
                                Choose file
                            </Button>
                        )}
                    </div>
                    {errors.file && (
                        <p className="po-contact-field-error" role="alert">
                            {errors.file}
                        </p>
                    )}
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
                    {mutation.isError && (
                        <div className="po-contact-error" role="alert">
                            {errorText}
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
    const options = useQuery({ queryKey: ['contact-form', 'config'], queryFn: getContactConfig, staleTime: 60_000 });
    const [receipt, setReceipt] = useState<ContactReceipt | null>(null);
    return (
        <div className="po-contact-page">
            <header className="po-app-topbar po-contact-header">
                <div className="po-topbar-brand-region">
                    <div className="po-brand">
                        <span className="po-brand-mark" aria-hidden="true">
                            <FileCheck2 size={19} strokeWidth={1.8} />
                        </span>
                        <span className="po-brand-name">Order Request</span>
                    </div>
                </div>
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
                        ) : options.isError && !options.data ? (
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
        </div>
    );
}
