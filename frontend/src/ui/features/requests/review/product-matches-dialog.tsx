import { useState } from 'react';
import { Button, Input, Modal, Spinner } from '@heroui/react';
import { useTranslation } from 'react-i18next';
import type { BatchProductSuggestions, ProductMatchApply } from '@/infra/api/po-automation/contracts/resolutions';
import type { ProductSummary } from '@/infra/api/po-automation/contracts/products';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { useProductsList } from '@/ui/features/products/products-queries';
import { ProductImage } from '@/ui/features/products/components/product-image';

type Line = BatchProductSuggestions['lines'][number];
type Product = { id: number; sku: string; name: string; imageUrl?: string | null };
type Choice = { product: Product; selected: boolean; suggested: boolean };

function ProductSearch({ onSelect }: { onSelect: (product: ProductSummary) => void }) {
    const { t } = useTranslation(commonNamespace);
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const products = useProductsList({ page, search: search.trim() });
    return (
        <div className="po-batch-match-picker">
            <Input
                type="search"
                variant="secondary"
                aria-label={t('review.productMatches.search')}
                placeholder={t('products.filters.searchPlaceholder')}
                value={search}
                maxLength={200}
                onChange={(event) => {
                    setSearch(event.target.value);
                    setPage(1);
                }}
            />
            {products.isPending ? (
                <Spinner size="sm" />
            ) : products.isError ? (
                <div role="alert">
                    <p>{t('review.productMatches.searchError')}</p>
                    <Button size="sm" variant="secondary" onPress={() => void products.refetch()}>
                        {t('review.productMatches.retry')}
                    </Button>
                </div>
            ) : products.data?.items.length ? (
                <>
                    <ul>
                        {products.data.items.map((product) => (
                            <li key={product.id}>
                                <button type="button" onClick={() => onSelect(product)}>
                                    <ProductImage size="sm" url={product.imageUrl} />
                                    <span>
                                        <strong>{product.name}</strong>
                                        <small>{product.sku}</small>
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                    {products.data.totalPages > 1 && (
                        <nav aria-label={t('review.productMatches.search')}>
                            <Button
                                size="sm"
                                variant="secondary"
                                isDisabled={page <= 1}
                                onPress={() => setPage(page - 1)}
                            >
                                {t('review.productMatches.previous')}
                            </Button>
                            <span>{t('review.productMatches.page', { page, total: products.data.totalPages })}</span>
                            <Button
                                size="sm"
                                variant="secondary"
                                isDisabled={page >= products.data.totalPages}
                                onPress={() => setPage(page + 1)}
                            >
                                {t('review.productMatches.next')}
                            </Button>
                        </nav>
                    )}
                </>
            ) : (
                <p>{t('review.productMatches.empty')}</p>
            )}
        </div>
    );
}

export function ProductMatchesDialog({
    lines,
    pending,
    error,
    onClose,
    onApply,
}: {
    lines: Line[];
    pending: boolean;
    error: string | null;
    onClose: () => void;
    onApply: (body: ProductMatchApply) => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const [choices, setChoices] = useState<Record<number, Choice>>(() =>
        Object.fromEntries(
            lines
                .filter((line) => line.product)
                .map((line) => [line.lineNumber, { product: line.product!, selected: true, suggested: true }]),
        ),
    );
    const [searchLine, setSearchLine] = useState<number | null>(null);
    const selected = lines.filter((line) => choices[line.lineNumber]?.selected);
    return (
        <Modal>
            <Modal.Backdrop
                isOpen
                onOpenChange={(open) => {
                    if (!open && !pending) onClose();
                }}
                isDismissable={!pending}
                isKeyboardDismissDisabled={pending}
            >
                <Modal.Container size="lg" placement="center" scroll="inside">
                    <Modal.Dialog
                        aria-label={t('review.productMatches.title')}
                        className="po-review-decision-dialog is-picker"
                    >
                        <Modal.Header className="po-review-decision-header">
                            <Modal.Heading>{t('review.productMatches.title')}</Modal.Heading>
                            {!pending && <Modal.CloseTrigger />}
                        </Modal.Header>
                        <Modal.Body className="po-review-decision-body">
                            <p>{t('review.productMatches.description')}</p>
                            <div className="po-batch-match-list">
                                {lines.map((line) => {
                                    const choice = choices[line.lineNumber];
                                    const number = line.sourceLineNumber || String(line.lineNumber);
                                    return (
                                        <section key={line.lineNumber} className="po-batch-match-card">
                                            <strong>
                                                {t('review.productMatches.line', { number })} ·{' '}
                                                {line.description || '—'}
                                            </strong>
                                            <small>
                                                {t('review.productMatches.poCode', { code: line.productCode || '—' })}
                                            </small>
                                            {choice ? (
                                                <div className="po-batch-match-choice">
                                                    <input
                                                        type="checkbox"
                                                        aria-label={t('review.productMatches.select', { number })}
                                                        checked={choice.selected}
                                                        disabled={pending}
                                                        onChange={(event) =>
                                                            setChoices({
                                                                ...choices,
                                                                [line.lineNumber]: {
                                                                    ...choice,
                                                                    selected: event.target.checked,
                                                                },
                                                            })
                                                        }
                                                    />
                                                    <ProductImage size="sm" url={choice.product.imageUrl} />
                                                    <span>
                                                        <small>
                                                            {t(
                                                                choice.suggested
                                                                    ? 'review.productMatches.suggested'
                                                                    : 'review.productMatches.selectedProduct',
                                                            )}
                                                        </small>
                                                        <strong>{choice.product.name}</strong>
                                                        <small>
                                                            {t('review.productMatches.sku', {
                                                                sku: choice.product.sku,
                                                            })}
                                                        </small>
                                                    </span>
                                                </div>
                                            ) : (
                                                <p>{t('review.productMatches.noMatch')}</p>
                                            )}
                                            <Button
                                                size="sm"
                                                variant="secondary"
                                                isDisabled={pending}
                                                onPress={() =>
                                                    setSearchLine(
                                                        searchLine === line.lineNumber ? null : line.lineNumber,
                                                    )
                                                }
                                            >
                                                {t(
                                                    searchLine === line.lineNumber
                                                        ? 'review.productMatches.closePicker'
                                                        : choice
                                                          ? 'review.productMatches.change'
                                                          : 'review.productMatches.search',
                                                )}
                                            </Button>
                                            {searchLine === line.lineNumber && (
                                                <ProductSearch
                                                    key={line.lineNumber}
                                                    onSelect={(product) => {
                                                        setChoices({
                                                            ...choices,
                                                            [line.lineNumber]: {
                                                                product,
                                                                selected: true,
                                                                suggested: false,
                                                            },
                                                        });
                                                        setSearchLine(null);
                                                    }}
                                                />
                                            )}
                                        </section>
                                    );
                                })}
                            </div>
                            {error && (
                                <p className="po-review-decision-error" role="alert">
                                    {error}
                                </p>
                            )}
                        </Modal.Body>
                        <Modal.Footer className="po-review-decision-footer">
                            <span>{t('review.productMatches.selected', { count: selected.length })}</span>
                            <Button size="sm" variant="secondary" isDisabled={pending} onPress={onClose}>
                                {t('review.decision.cancel')}
                            </Button>
                            <Button
                                size="sm"
                                variant="primary"
                                isDisabled={pending || !selected.length}
                                isPending={pending}
                                onPress={() =>
                                    onApply({
                                        matches: selected.map((line) => ({
                                            lineNumber: line.lineNumber,
                                            productId: choices[line.lineNumber].product.id,
                                            expectedProductCode: line.productCode,
                                            expectedDescription: line.description,
                                            expectedProductSku: choices[line.lineNumber].product.sku,
                                            expectedProductName: choices[line.lineNumber].product.name,
                                        })),
                                    })
                                }
                            >
                                {t('review.productMatches.apply', { count: selected.length })}
                            </Button>
                        </Modal.Footer>
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </Modal>
    );
}
