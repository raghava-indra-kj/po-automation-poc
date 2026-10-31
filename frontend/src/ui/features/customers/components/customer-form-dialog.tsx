import { useId, useState } from 'react';
import { Button, FieldError, Input, Label, Modal, Spinner, TextArea, TextField } from '@heroui/react';
import { CircleAlert, Plus, Save, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/infra/api/api-error';
import {
    MAX_CUSTOMER_ADDRESSES,
    type CustomerDetails,
    type CustomerInput,
} from '@/infra/api/po-automation/contracts/customers';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { ErrorState } from '@/ui/components/error-state';
import { getSafeErrorMessage } from '@/ui/components/get-safe-error-message';
import {
    customerDraftFromDetails,
    emptyCustomerDraft,
    newAddressDraft,
    validateCustomerDraft,
    type AddressDraft,
    type CustomerDraft,
    type CustomerFormErrors,
} from '../customer-form';
import { useCustomer, useSaveCustomer } from '../customers-queries';

/** `{ id: null }` creates a customer; a numeric id edits that customer. */
export type CustomerFormTarget = { id: number | null };

export function CustomerFormDialog({
    target,
    onClose,
    onSaved,
}: {
    target: CustomerFormTarget | null;
    onClose: () => void;
    onSaved: (customer: CustomerDetails) => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const editingId = target?.id ?? null;
    const details = useCustomer(editingId);
    const save = useSaveCustomer();
    const title = t(editingId === null ? 'customers.form.createTitle' : 'customers.form.editTitle');

    function close() {
        if (!save.isPending) onClose();
    }

    let content;
    if (target === null) {
        content = null;
    } else if (editingId !== null && details.isError) {
        content = (
            <Modal.Body className="po-products-dialog-body">
                <ErrorState error={details.error} onRetry={() => void details.refetch()} />
            </Modal.Body>
        );
    } else if (editingId !== null && !details.data) {
        content = (
            <Modal.Body className="po-products-dialog-body">
                <div role="status" className="po-list-loading">
                    {t('customers.form.loading')}
                </div>
            </Modal.Body>
        );
    } else {
        content = (
            <CustomerForm
                // Remount per customer so the draft always starts from the loaded record.
                key={editingId ?? 'new'}
                customerId={editingId}
                initial={
                    details.data && editingId !== null ? customerDraftFromDetails(details.data) : emptyCustomerDraft()
                }
                isPending={save.isPending}
                onCancel={close}
                onSubmit={(customer) => save.mutateAsync({ id: editingId, customer })}
                onSaved={onSaved}
            />
        );
    }

    return (
        <Modal>
            <Modal.Backdrop
                isOpen={target !== null}
                onOpenChange={(open) => {
                    if (!open) close();
                }}
                isDismissable={!save.isPending}
                isKeyboardDismissDisabled={save.isPending}
            >
                <Modal.Container size="lg" placement="center" scroll="inside">
                    <Modal.Dialog aria-label={title} className="po-products-dialog po-products-form-dialog">
                        <Modal.Header className="po-products-dialog-header">
                            <Modal.Heading>{title}</Modal.Heading>
                            {!save.isPending && <Modal.CloseTrigger />}
                        </Modal.Header>
                        {content}
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </Modal>
    );
}

function CustomerForm({
    customerId,
    initial,
    isPending,
    onCancel,
    onSubmit,
    onSaved,
}: {
    customerId: number | null;
    initial: CustomerDraft;
    isPending: boolean;
    onCancel: () => void;
    onSubmit: (customer: CustomerInput) => Promise<CustomerDetails>;
    onSaved: (customer: CustomerDetails) => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const [draft, setDraft] = useState(initial);
    const [errors, setErrors] = useState<CustomerFormErrors>({});
    const [attempted, setAttempted] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);

    function change(next: CustomerDraft) {
        setDraft(next);
        // Re-check as the user corrects fields, but only after the first save attempt.
        if (attempted) setErrors(validateCustomerDraft(next).errors);
    }

    function changeAddress(index: number, changes: Partial<AddressDraft>) {
        change({
            ...draft,
            addresses: draft.addresses.map((address, addressIndex) => {
                if (changes.isDefault)
                    return { ...address, ...(addressIndex === index ? changes : { isDefault: false }) };
                return addressIndex === index ? { ...address, ...changes } : address;
            }),
        });
    }

    function removeAddress(index: number) {
        const addresses = draft.addresses.filter((_, addressIndex) => addressIndex !== index);
        // Keep a default while any address remains.
        if (addresses.length > 0 && !addresses.some((address) => address.isDefault)) {
            addresses[0] = { ...addresses[0], isDefault: true };
        }
        change({ ...draft, addresses });
    }

    async function submit() {
        if (isPending) return;
        setAttempted(true);
        setSaveError(null);
        const result = validateCustomerDraft(draft);
        setErrors(result.errors);
        if (!result.input) return;
        try {
            onSaved(await onSubmit(result.input));
        } catch (error) {
            if (error instanceof ApiError && error.code === 'customers.duplicate_gstin') {
                setErrors((current) => ({ ...current, gstin: 'customers.form.errors.duplicateGstin' }));
            } else if (error instanceof ApiError && error.code === 'customers.duplicate_email') {
                setErrors((current) => ({ ...current, contactEmail: 'customers.form.errors.duplicateEmail' }));
            } else {
                setSaveError(getSafeErrorMessage(error) || t('customers.form.saveFailed'));
            }
        }
    }

    return (
        <form
            className="po-products-form"
            noValidate
            onSubmit={(event) => {
                event.preventDefault();
                void submit();
            }}
        >
            <Modal.Body className="po-products-dialog-body">
                <div className="po-products-form-grid">
                    <CustomerField
                        label={t('customers.form.name')}
                        value={draft.name}
                        maxLength={255}
                        placeholder={t('customers.form.placeholders.name')}
                        error={errors.name && t(errors.name)}
                        isReadOnly={isPending}
                        className="po-products-form-wide"
                        onChange={(name) => change({ ...draft, name })}
                    />
                    <CustomerField
                        label={t('customers.form.gstin')}
                        value={draft.gstin}
                        maxLength={20}
                        placeholder={t('customers.form.placeholders.gstin')}
                        error={errors.gstin && t(errors.gstin)}
                        isReadOnly={isPending}
                        onChange={(gstin) => change({ ...draft, gstin })}
                    />
                    <CustomerField
                        label={t('customers.form.contactEmail')}
                        value={draft.contactEmail}
                        maxLength={320}
                        inputMode="email"
                        placeholder={t('customers.form.placeholders.contactEmail')}
                        error={errors.contactEmail && t(errors.contactEmail)}
                        isReadOnly={isPending}
                        className="po-products-form-wide"
                        onChange={(contactEmail) => change({ ...draft, contactEmail })}
                    />
                </div>

                <section className="po-products-slabs" aria-label={t('customers.form.addresses.title')}>
                    <header className="po-products-slabs-header">
                        <h3>{t('customers.form.addresses.title')}</h3>
                        <Button
                            size="sm"
                            variant="secondary"
                            isDisabled={isPending || draft.addresses.length >= MAX_CUSTOMER_ADDRESSES}
                            onPress={() =>
                                change({
                                    ...draft,
                                    addresses: [...draft.addresses, newAddressDraft(draft.addresses.length === 0)],
                                })
                            }
                        >
                            <Plus size={14} aria-hidden="true" />
                            {t('customers.form.addresses.add')}
                        </Button>
                    </header>
                    {draft.addresses.length > 0 && (
                        <ol className="po-products-slab-list">
                            {draft.addresses.map((address, index) => {
                                const number = index + 1;
                                const addressError = errors[`addresses.${index}.address`];
                                return (
                                    <li key={address.key} className="po-customers-address">
                                        <div className="po-customers-address-header">
                                            <strong>{t('customers.form.addresses.heading', { number })}</strong>
                                            <label className="po-customers-default">
                                                <input
                                                    type="radio"
                                                    name="default-address"
                                                    checked={address.isDefault}
                                                    disabled={isPending}
                                                    onChange={() => changeAddress(index, { isDefault: true })}
                                                />
                                                {t('customers.form.addresses.default')}
                                            </label>
                                            <Button
                                                isIconOnly
                                                size="sm"
                                                variant="ghost"
                                                className="po-products-delete"
                                                aria-label={t('customers.form.addresses.remove', { number })}
                                                isDisabled={isPending}
                                                onPress={() => removeAddress(index)}
                                            >
                                                <Trash2 size={16} aria-hidden="true" />
                                            </Button>
                                        </div>
                                        <div className="po-products-form-grid">
                                            <CustomerField
                                                label={t('customers.form.addresses.name', { number })}
                                                value={address.name}
                                                maxLength={255}
                                                placeholder={t('customers.form.placeholders.addressName')}
                                                isReadOnly={isPending}
                                                onChange={(name) => changeAddress(index, { name })}
                                            />
                                            <CustomerField
                                                label={t('customers.form.addresses.address', { number })}
                                                value={address.address}
                                                maxLength={2000}
                                                multiline
                                                placeholder={t('customers.form.placeholders.address')}
                                                error={addressError && t(addressError)}
                                                isReadOnly={isPending}
                                                className="po-products-form-wide"
                                                onChange={(value) => changeAddress(index, { address: value })}
                                            />
                                            <CustomerField
                                                label={t('customers.form.addresses.city', { number })}
                                                value={address.city}
                                                maxLength={100}
                                                placeholder={t('customers.form.placeholders.city')}
                                                isReadOnly={isPending}
                                                onChange={(city) => changeAddress(index, { city })}
                                            />
                                            <CustomerField
                                                label={t('customers.form.addresses.region', { number })}
                                                value={address.region}
                                                maxLength={100}
                                                placeholder={t('customers.form.placeholders.region')}
                                                isReadOnly={isPending}
                                                onChange={(region) => changeAddress(index, { region })}
                                            />
                                            <CustomerField
                                                label={t('customers.form.addresses.postalCode', { number })}
                                                value={address.postalCode}
                                                maxLength={20}
                                                placeholder={t('customers.form.placeholders.postalCode')}
                                                isReadOnly={isPending}
                                                onChange={(postalCode) => changeAddress(index, { postalCode })}
                                            />
                                        </div>
                                    </li>
                                );
                            })}
                        </ol>
                    )}
                </section>

                {saveError && (
                    <p className="po-products-form-error" role="alert">
                        <CircleAlert size={16} aria-hidden="true" />
                        {saveError}
                    </p>
                )}
            </Modal.Body>
            <Modal.Footer className="po-products-dialog-footer">
                <Button size="sm" variant="secondary" onPress={onCancel} isDisabled={isPending}>
                    {t('customers.actions.cancel')}
                </Button>
                <Button size="sm" variant="primary" type="submit" isDisabled={isPending} isPending={isPending}>
                    {isPending ? <Spinner size="sm" /> : <Save size={16} aria-hidden="true" />}
                    {t(
                        isPending
                            ? 'customers.form.saving'
                            : customerId === null
                              ? 'customers.form.create'
                              : 'customers.form.save',
                    )}
                </Button>
            </Modal.Footer>
        </form>
    );
}

function CustomerField({
    label,
    value,
    onChange,
    error,
    isReadOnly,
    maxLength,
    placeholder,
    inputMode,
    multiline,
    className,
}: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    error?: string;
    isReadOnly: boolean;
    maxLength: number;
    placeholder?: string;
    inputMode?: 'email';
    multiline?: boolean;
    className?: string;
}) {
    const inputId = useId();
    const errorId = `${inputId}-error`;
    const shared = {
        id: inputId,
        variant: 'secondary' as const,
        value,
        maxLength,
        placeholder,
        readOnly: isReadOnly,
        'aria-describedby': error ? errorId : undefined,
    };
    return (
        <TextField
            className={className ? `po-products-field ${className}` : 'po-products-field'}
            isReadOnly={isReadOnly}
            isInvalid={Boolean(error)}
            validationBehavior="aria"
        >
            <Label htmlFor={inputId} className="po-products-field-label">
                {label}
            </Label>
            {multiline ? (
                <TextArea {...shared} rows={2} onChange={(event) => onChange(event.target.value)} />
            ) : (
                <Input
                    {...shared}
                    type="text"
                    inputMode={inputMode}
                    onChange={(event) => onChange(event.target.value)}
                />
            )}
            {error && (
                <FieldError id={errorId} className="po-products-field-error">
                    {error}
                </FieldError>
            )}
        </TextField>
    );
}
