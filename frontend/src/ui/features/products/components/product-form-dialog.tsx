import { useId, useState } from 'react';
import { Button, FieldError, Input, Label, Modal, Spinner, TextField } from '@heroui/react';
import { CircleAlert, Plus, Save, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/infra/api/api-error';
import {
    MAX_DISCOUNT_SLABS,
    MAX_UNIT_CONVERSIONS,
    type ProductDetails,
    type ProductInput,
} from '@/infra/api/po-automation/contracts/products';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { ErrorState } from '@/ui/components/error-state';
import { getSafeErrorMessage } from '@/ui/components/get-safe-error-message';
import {
    emptyProductDraft,
    newSlabDraft,
    newUnitConversionDraft,
    productDraftFromDetails,
    validateProductDraft,
    type ProductDraft,
    type ProductFormErrors,
    type SlabDraft,
    type UnitConversionDraft,
} from '../product-form';
import { ProductImageEditor } from './product-image';
import { useProduct, useSaveProduct } from '../products-queries';

/** `{ id: null }` creates a product; a numeric id edits that product. */
export type ProductFormTarget = { id: number | null };

export function ProductFormDialog({
    target,
    onClose,
    onSaved,
    createForLine,
}: {
    target: ProductFormTarget | null;
    onClose: () => void;
    onSaved: (product: ProductDetails) => void;
    createForLine?: {
        name: string;
        reference: { code: string | null; unit: string | null; price: string | null };
        submit: (product: ProductInput) => Promise<void>;
    };
}) {
    const { t } = useTranslation(commonNamespace);
    const editingId = target?.id ?? null;
    const details = useProduct(editingId);
    const save = useSaveProduct();
    const [creatingForLine, setCreatingForLine] = useState(false);
    const pending = save.isPending || creatingForLine;
    const title = t(editingId === null ? 'products.form.createTitle' : 'products.form.editTitle');

    function close() {
        if (!pending) onClose();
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
                    {t('products.form.loading')}
                </div>
            </Modal.Body>
        );
    } else {
        content = (
            <ProductForm
                // Remount per product so the draft always starts from the loaded record.
                key={editingId ?? 'new'}
                productId={editingId}
                imageUrl={details.data?.imageUrl}
                initial={
                    details.data && editingId !== null
                        ? productDraftFromDetails(details.data)
                        : { ...emptyProductDraft(), name: createForLine?.name ?? '' }
                }
                isPending={pending}
                createForLine={Boolean(createForLine)}
                reference={createForLine?.reference}
                onCancel={close}
                onSubmit={async (product, image, removeImage) => {
                    if (createForLine) {
                        setCreatingForLine(true);
                        try {
                            await createForLine.submit(product);
                            onClose();
                        } finally {
                            setCreatingForLine(false);
                        }
                    } else {
                        onSaved(await save.mutateAsync({ id: editingId, product, image, removeImage }));
                    }
                }}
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
                isDismissable={!pending}
                isKeyboardDismissDisabled={pending}
            >
                <Modal.Container size="lg" placement="center" scroll="inside">
                    <Modal.Dialog aria-label={title} className="po-products-dialog po-products-form-dialog">
                        <Modal.Header className="po-products-dialog-header">
                            <Modal.Heading>{title}</Modal.Heading>
                            {!pending && <Modal.CloseTrigger />}
                        </Modal.Header>
                        {content}
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </Modal>
    );
}

function ProductForm({
    productId,
    imageUrl,
    initial,
    isPending,
    onCancel,
    onSubmit,
    createForLine,
    reference,
}: {
    productId: number | null;
    imageUrl?: string | null;
    initial: ProductDraft;
    isPending: boolean;
    onCancel: () => void;
    onSubmit: (product: ProductInput, image?: File | null, removeImage?: boolean) => Promise<void>;
    createForLine: boolean;
    reference?: { code: string | null; unit: string | null; price: string | null };
}) {
    const { t } = useTranslation(commonNamespace);
    const [draft, setDraft] = useState(initial);
    const [image, setImage] = useState<File | null>(null);
    const [removeImage, setRemoveImage] = useState(false);
    const [errors, setErrors] = useState<ProductFormErrors>({});
    const [attempted, setAttempted] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);

    function change(next: ProductDraft) {
        setDraft(next);
        // Re-check as the user corrects fields, but only after the first save attempt.
        if (attempted) setErrors(validateProductDraft(next).errors);
    }

    function changeSlab(index: number, changes: Partial<SlabDraft>) {
        change({
            ...draft,
            discountSlabs: draft.discountSlabs.map((slab, slabIndex) =>
                slabIndex === index ? { ...slab, ...changes } : slab,
            ),
        });
    }

    async function submit() {
        if (isPending) return;
        setAttempted(true);
        setSaveError(null);
        const result = validateProductDraft(draft);
        setErrors(result.errors);
        if (!result.input) return;
        try {
            await onSubmit(result.input, image, removeImage);
        } catch (error) {
            if (error instanceof ApiError && error.code === 'products.duplicate_sku') {
                setErrors((current) => ({ ...current, sku: 'products.form.errors.duplicateSku' }));
            } else {
                setSaveError(getSafeErrorMessage(error) || t('products.form.saveFailed'));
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
                {reference && (
                    <p>
                        {t('review.resolutions.poReference', {
                            code: reference.code || '—',
                            unit: reference.unit || '—',
                            price: reference.price || '—',
                        })}
                    </p>
                )}
                {!createForLine && (
                    <ProductImageEditor
                        url={imageUrl}
                        file={image}
                        removed={removeImage}
                        disabled={isPending}
                        onChange={(file, removed) => {
                            setImage(file);
                            setRemoveImage(removed);
                        }}
                    />
                )}
                <div className="po-products-form-grid po-product-fields">
                    <ProductField
                        label={t('products.form.sku')}
                        isRequired
                        value={draft.sku}
                        maxLength={100}
                        placeholder={t('products.form.placeholders.sku')}
                        error={errors.sku && t(errors.sku)}
                        isReadOnly={isPending}
                        onChange={(sku) => change({ ...draft, sku })}
                    />
                    <ProductField
                        label={t('products.form.name')}
                        isRequired
                        value={draft.name}
                        maxLength={255}
                        placeholder={t('products.form.placeholders.name')}
                        error={errors.name && t(errors.name)}
                        isReadOnly={isPending}
                        className="po-products-form-wide"
                        onChange={(name) => change({ ...draft, name })}
                    />
                    <ProductField
                        label={t('products.form.uom')}
                        isRequired
                        value={draft.uom}
                        maxLength={40}
                        placeholder={t('products.form.placeholders.uom')}
                        error={errors.uom && t(errors.uom)}
                        isReadOnly={isPending}
                        onChange={(uom) => change({ ...draft, uom })}
                    />
                    <ProductField
                        label={t('products.form.shipperSize')}
                        isRequired
                        value={draft.shipperSize}
                        maxLength={10}
                        inputMode="numeric"
                        placeholder={t('products.form.placeholders.shipperSize')}
                        error={errors.shipperSize && t(errors.shipperSize)}
                        isReadOnly={isPending}
                        onChange={(shipperSize) => change({ ...draft, shipperSize })}
                    />
                    <ProductField
                        label={t('products.form.listPrice')}
                        isRequired
                        value={draft.listPrice}
                        maxLength={19}
                        inputMode="decimal"
                        placeholder={t('products.form.placeholders.listPrice')}
                        className="po-products-form-end"
                        error={errors.listPrice && t(errors.listPrice)}
                        isReadOnly={isPending}
                        onChange={(listPrice) => change({ ...draft, listPrice })}
                    />
                    <ProductField
                        label={t('products.form.taxRate')}
                        isRequired
                        value={draft.taxRate}
                        maxLength={6}
                        inputMode="decimal"
                        placeholder={t('products.form.placeholders.taxRate')}
                        error={errors.taxRate && t(errors.taxRate)}
                        isReadOnly={isPending}
                        onChange={(taxRate) => change({ ...draft, taxRate })}
                    />
                </div>

                <UnitConversionsFields
                    standardUnit={draft.uom.trim()}
                    conversions={draft.unitConversions}
                    errors={errors}
                    isPending={isPending}
                    onChange={(unitConversions) => change({ ...draft, unitConversions })}
                />

                <section className="po-products-slabs" aria-label={t('products.form.slabs.title')}>
                    <header className="po-products-slabs-header">
                        <h3>{t('products.form.slabs.title')}</h3>
                        <Button
                            size="sm"
                            variant="secondary"
                            isDisabled={isPending || draft.discountSlabs.length >= MAX_DISCOUNT_SLABS}
                            onPress={() =>
                                change({ ...draft, discountSlabs: [...draft.discountSlabs, newSlabDraft()] })
                            }
                        >
                            <Plus size={14} aria-hidden="true" />
                            {t('products.form.slabs.add')}
                        </Button>
                    </header>
                    {draft.discountSlabs.length > 0 && (
                        <div className="po-products-slab-table">
                            <div className="po-products-slab-headings" aria-hidden="true">
                                <span className="label--required">{t('products.form.slabs.columns.minQuantity')}</span>
                                <span>{t('products.form.slabs.columns.maxQuantity')}</span>
                                <span className="label--required">{t('products.form.slabs.columns.discountPct')}</span>
                            </div>
                            <ol className="po-products-slab-list">
                                {draft.discountSlabs.map((slab, index) => {
                                    const rowError = errors[`discountSlabs.${index}`];
                                    const number = index + 1;
                                    return (
                                        <li key={slab.key} className="po-products-slab">
                                            <div className="po-products-slab-fields">
                                                <ProductField
                                                    label={t('products.form.slabs.minQuantity', { number })}
                                                    isRequired
                                                    isLabelHidden
                                                    value={slab.minQuantity}
                                                    maxLength={19}
                                                    inputMode="decimal"
                                                    placeholder={t('products.form.placeholders.minQuantity')}
                                                    error={
                                                        errors[`discountSlabs.${index}.minQuantity`] &&
                                                        t(errors[`discountSlabs.${index}.minQuantity`])
                                                    }
                                                    isReadOnly={isPending}
                                                    onChange={(minQuantity) => changeSlab(index, { minQuantity })}
                                                />
                                                <ProductField
                                                    label={t('products.form.slabs.maxQuantity', { number })}
                                                    isLabelHidden
                                                    value={slab.maxQuantity}
                                                    maxLength={19}
                                                    inputMode="decimal"
                                                    placeholder={t('products.form.placeholders.maxQuantity')}
                                                    error={
                                                        errors[`discountSlabs.${index}.maxQuantity`] &&
                                                        t(errors[`discountSlabs.${index}.maxQuantity`])
                                                    }
                                                    isReadOnly={isPending}
                                                    onChange={(maxQuantity) => changeSlab(index, { maxQuantity })}
                                                />
                                                <ProductField
                                                    label={t('products.form.slabs.discountPct', { number })}
                                                    isRequired
                                                    isLabelHidden
                                                    value={slab.discountPct}
                                                    maxLength={6}
                                                    inputMode="decimal"
                                                    placeholder={t('products.form.placeholders.discountPct')}
                                                    error={
                                                        errors[`discountSlabs.${index}.discountPct`] &&
                                                        t(errors[`discountSlabs.${index}.discountPct`])
                                                    }
                                                    isReadOnly={isPending}
                                                    onChange={(discountPct) => changeSlab(index, { discountPct })}
                                                />
                                                <Button
                                                    isIconOnly
                                                    size="sm"
                                                    variant="ghost"
                                                    className="po-products-delete"
                                                    aria-label={t('products.form.slabs.remove', { number })}
                                                    isDisabled={isPending}
                                                    onPress={() =>
                                                        change({
                                                            ...draft,
                                                            discountSlabs: draft.discountSlabs.filter(
                                                                (_, slabIndex) => slabIndex !== index,
                                                            ),
                                                        })
                                                    }
                                                >
                                                    <Trash2 size={16} aria-hidden="true" />
                                                </Button>
                                            </div>
                                            {rowError && (
                                                <p className="po-products-form-error" role="alert">
                                                    <CircleAlert size={14} aria-hidden="true" />
                                                    {t(rowError)}
                                                </p>
                                            )}
                                        </li>
                                    );
                                })}
                            </ol>
                        </div>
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
                    {t('products.actions.cancel')}
                </Button>
                <Button size="sm" variant="primary" type="submit" isDisabled={isPending} isPending={isPending}>
                    {isPending ? <Spinner size="sm" /> : <Save size={16} aria-hidden="true" />}
                    {t(
                        isPending
                            ? 'products.form.saving'
                            : productId === null
                              ? createForLine
                                  ? 'review.resolutions.createAndLink'
                                  : 'products.form.create'
                              : 'products.form.save',
                    )}
                </Button>
            </Modal.Footer>
        </form>
    );
}

const localizedUnits = ['bottle', 'can', 'cartridge', 'tube', 'piece', 'pack', 'case', 'carton'] as const;

function UnitConversionsFields({
    standardUnit,
    conversions,
    errors,
    isPending,
    onChange,
}: {
    standardUnit: string;
    conversions: UnitConversionDraft[];
    errors: ProductFormErrors;
    isPending: boolean;
    onChange: (rules: UnitConversionDraft[]) => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const unitKey = localizedUnits.find((unit) => unit === standardUnit.toLowerCase());
    const unitName = unitKey ? t(`products.form.conversions.unitNames.${unitKey}`) : standardUnit;
    const factorLabel = unitName
        ? t('products.form.conversions.factor', { unit: unitName })
        : t('products.form.conversions.standardFactor');

    function changeRule(index: number, change: Partial<UnitConversionDraft>) {
        onChange(conversions.map((rule, ruleIndex) => (ruleIndex === index ? { ...rule, ...change } : rule)));
    }

    return (
        <section className="po-products-slabs" aria-label={t('products.form.conversions.title')}>
            <header className="po-products-slabs-header">
                <h3>{t('products.form.conversions.title')}</h3>
                <Button
                    size="sm"
                    variant="secondary"
                    isDisabled={isPending || conversions.length >= MAX_UNIT_CONVERSIONS}
                    onPress={() => onChange([...conversions, newUnitConversionDraft()])}
                >
                    <Plus size={14} aria-hidden="true" />
                    {t('products.form.conversions.add')}
                </Button>
            </header>
            {conversions.length > 0 && (
                <ol className="po-products-slab-list">
                    {conversions.map((rule, index) => {
                        const unitError = errors[`unitConversions.${index}.alternateUnit`];
                        const factorError = errors[`unitConversions.${index}.factor`];
                        return (
                            <li key={rule.key} className="po-product-conversion-fields">
                                <ProductField
                                    label={t('products.form.conversions.alternateUnit')}
                                    isRequired
                                    value={rule.alternateUnit}
                                    maxLength={40}
                                    placeholder={t('products.form.conversions.unitPlaceholder')}
                                    error={unitError && t(unitError)}
                                    isReadOnly={isPending}
                                    onChange={(alternateUnit) => changeRule(index, { alternateUnit })}
                                />
                                <ProductField
                                    label={factorLabel}
                                    isRequired
                                    value={rule.factor}
                                    maxLength={19}
                                    inputMode="decimal"
                                    placeholder={t('products.form.conversions.factorPlaceholder')}
                                    error={factorError && t(factorError)}
                                    isReadOnly={isPending}
                                    onChange={(factor) => changeRule(index, { factor })}
                                />
                                <Button
                                    isIconOnly
                                    size="sm"
                                    variant="ghost"
                                    className="po-products-delete"
                                    aria-label={t('products.form.conversions.remove', { number: index + 1 })}
                                    isDisabled={isPending}
                                    onPress={() => onChange(conversions.filter((_, ruleIndex) => ruleIndex !== index))}
                                >
                                    <Trash2 size={16} aria-hidden="true" />
                                </Button>
                            </li>
                        );
                    })}
                </ol>
            )}
        </section>
    );
}

function ProductField({
    label,
    value,
    onChange,
    error,
    isReadOnly,
    maxLength,
    placeholder,
    inputMode,
    className,
    isLabelHidden = false,
    isRequired = false,
}: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    error?: string;
    isReadOnly: boolean;
    maxLength: number;
    placeholder?: string;
    inputMode?: 'numeric' | 'decimal';
    className?: string;
    /** For fields under a shared column heading: the label stays for screen readers only. */
    isLabelHidden?: boolean;
    /** Marks the label with the red asterisk; checks stay with the form's own validation. */
    isRequired?: boolean;
}) {
    const inputId = useId();
    const errorId = `${inputId}-error`;
    return (
        <TextField
            className={className ? `po-products-field ${className}` : 'po-products-field'}
            isReadOnly={isReadOnly}
            isRequired={isRequired}
            isInvalid={Boolean(error)}
            validationBehavior="aria"
        >
            <Label htmlFor={inputId} className={isLabelHidden ? 'sr-only' : 'po-products-field-label'}>
                {label}
            </Label>
            <Input
                id={inputId}
                variant="secondary"
                type="text"
                inputMode={inputMode}
                value={value}
                maxLength={maxLength}
                placeholder={placeholder}
                readOnly={isReadOnly}
                aria-describedby={error ? errorId : undefined}
                onChange={(event) => onChange(event.target.value)}
            />
            {error && (
                <FieldError id={errorId} className="po-products-field-error">
                    {error}
                </FieldError>
            )}
        </TextField>
    );
}
