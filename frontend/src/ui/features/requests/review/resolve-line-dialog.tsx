import { useId, useState } from 'react';
import { Button, Input, Label, Modal, Spinner, TextArea, TextField } from '@heroui/react';
import { CircleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { LineIssue, ResolutionAction } from '@/infra/api/po-automation/contracts/resolutions';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { useProductsList } from '@/ui/features/products/products-queries';
import { lineIssueKey } from './line-check-issues';
import { resolutionActionKey } from './resolution-history';

export type ResolveTarget = { lineNumber: number; issue: LineIssue; action: ResolutionAction };

/** Confirms one resolution action with an optional note; mapping a product also asks which product. */
export function ResolveLineDialog({
    target,
    isPending,
    error,
    onClose,
    onConfirm,
}: {
    target: ResolveTarget | null;
    isPending: boolean;
    error: string | null;
    onClose: () => void;
    onConfirm: (note: string | null, productId: number | null) => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const title = target ? t(`review.resolutions.actions.${resolutionActionKey[target.action]}`) : '';
    return (
        <Modal>
            <Modal.Backdrop
                isOpen={target !== null}
                onOpenChange={(open) => {
                    if (!open && !isPending) onClose();
                }}
                isDismissable={!isPending}
                isKeyboardDismissDisabled={isPending}
            >
                <Modal.Container size="sm" placement="center" scroll="inside">
                    <Modal.Dialog aria-label={title} className="po-review-decision-dialog">
                        <Modal.Header className="po-review-decision-header">
                            <Modal.Heading>{title}</Modal.Heading>
                            {!isPending && <Modal.CloseTrigger />}
                        </Modal.Header>
                        {target && (
                            // Remount per target so the note and product choice always start empty.
                            <ResolveLineForm
                                key={`${target.lineNumber}-${target.issue}-${target.action}`}
                                target={target}
                                isPending={isPending}
                                error={error}
                                onClose={onClose}
                                onConfirm={onConfirm}
                            />
                        )}
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </Modal>
    );
}

function ResolveLineForm({
    target,
    isPending,
    error,
    onClose,
    onConfirm,
}: {
    target: ResolveTarget;
    isPending: boolean;
    error: string | null;
    onClose: () => void;
    onConfirm: (note: string | null, productId: number | null) => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const noteId = useId();
    const [note, setNote] = useState('');
    const [productId, setProductId] = useState<number | null>(null);
    const mapping = target.action === 'MAP_PRODUCT';
    const actionKey = resolutionActionKey[target.action];
    return (
        <>
            <Modal.Body className="po-review-decision-body">
                <p>
                    {t(`review.resolutions.confirm.${actionKey}`, {
                        number: target.lineNumber,
                        issue: t(`review.checks.flags.${lineIssueKey[target.issue]}`),
                    })}
                </p>
                {mapping && <ProductPicker selected={productId} onSelect={setProductId} isDisabled={isPending} />}
                <TextField className="po-review-reject-field" isReadOnly={isPending}>
                    <Label htmlFor={noteId} className="po-review-reject-label">
                        {t('review.resolutions.noteLabel')}
                    </Label>
                    <TextArea
                        id={noteId}
                        variant="secondary"
                        rows={2}
                        maxLength={2000}
                        placeholder={t('review.resolutions.notePlaceholder')}
                        value={note}
                        readOnly={isPending}
                        onChange={(event) => setNote(event.target.value)}
                    />
                </TextField>
                {error && (
                    <p className="po-review-decision-error" role="alert">
                        <CircleAlert size={16} aria-hidden="true" />
                        {error}
                    </p>
                )}
            </Modal.Body>
            <Modal.Footer className="po-review-decision-footer">
                <Button size="sm" variant="secondary" onPress={onClose} isDisabled={isPending}>
                    {t('review.decision.cancel')}
                </Button>
                <Button
                    size="sm"
                    variant={target.action === 'REMOVE_LINE' ? 'danger' : 'primary'}
                    isDisabled={isPending || (mapping && productId === null)}
                    isPending={isPending}
                    onPress={() => onConfirm(note.trim() || null, mapping ? productId : null)}
                >
                    {isPending && <Spinner size="sm" />}
                    {t(isPending ? 'review.resolutions.applying' : `review.resolutions.actions.${actionKey}`)}
                </Button>
            </Modal.Footer>
        </>
    );
}

function ProductPicker({
    selected,
    onSelect,
    isDisabled,
}: {
    selected: number | null;
    onSelect: (id: number) => void;
    isDisabled: boolean;
}) {
    const { t } = useTranslation(commonNamespace);
    const [search, setSearch] = useState('');
    const products = useProductsList({ page: 1, search: search.trim() });
    const items = products.data?.items ?? [];
    return (
        <fieldset className="po-resolve-products" disabled={isDisabled}>
            <legend>{t('review.resolutions.pickProduct')}</legend>
            <Input
                type="search"
                variant="secondary"
                aria-label={t('products.filters.search')}
                placeholder={t('products.filters.searchPlaceholder')}
                value={search}
                maxLength={200}
                onChange={(event) => setSearch(event.target.value)}
            />
            {products.isPending ? (
                <p role="status">{t('products.table.loading')}</p>
            ) : items.length === 0 ? (
                <p>{t('products.table.noMatchesTitle')}</p>
            ) : (
                <ul>
                    {items.map((product) => (
                        <li key={product.id}>
                            <label>
                                <input
                                    type="radio"
                                    name="resolve-product"
                                    checked={selected === product.id}
                                    onChange={() => onSelect(product.id)}
                                />
                                <strong>{product.sku}</strong>
                                <span>{product.name}</span>
                            </label>
                        </li>
                    ))}
                </ul>
            )}
        </fieldset>
    );
}
