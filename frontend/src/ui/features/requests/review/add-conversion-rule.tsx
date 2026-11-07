import { useState, type FormEvent } from 'react';
import { Button, Input, Spinner } from '@heroui/react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { getSafeErrorMessage } from '@/ui/components/get-safe-error-message';
import { ConversionRuleError, useAddConversionRule } from '@/ui/features/products/products-queries';

/** Adds the missing "1 BAG = ? KG" rule to the product without leaving the review. */
export function AddConversionRule({
    productId,
    productName,
    fromUnit,
    toUnit,
    isDisabled,
}: {
    productId: number;
    productName: string | null;
    fromUnit: string;
    toUnit: string;
    isDisabled: boolean;
}) {
    const { t } = useTranslation(commonNamespace);
    const [factor, setFactor] = useState('');
    const add = useAddConversionRule();

    function submit(event: FormEvent) {
        event.preventDefault();
        if (add.isPending || isDisabled) return;
        add.mutate({ productId, alternateUnit: fromUnit, factor: factor.trim() });
    }

    const error = add.error;
    const message = !error
        ? null
        : error instanceof ConversionRuleError
          ? t(error.key)
          : getSafeErrorMessage(error) || t('review.conversion.addRule.failed');

    return (
        <form className="po-add-rule" onSubmit={submit} aria-label={t('review.conversion.addRule.title')}>
            <strong>{t('review.conversion.addRule.title')}</strong>
            <div className="po-add-rule-row">
                <span>1 {fromUnit} =</span>
                <Input
                    variant="secondary"
                    inputMode="decimal"
                    value={factor}
                    maxLength={12}
                    aria-label={t('review.conversion.addRule.label', { from: fromUnit, to: toUnit })}
                    placeholder={t('review.conversion.addRule.placeholder')}
                    readOnly={add.isPending}
                    disabled={isDisabled}
                    onChange={(event) => setFactor(event.target.value)}
                />
                <span>{toUnit}</span>
                <Button
                    type="submit"
                    size="sm"
                    variant="primary"
                    isDisabled={isDisabled || add.isPending || !factor.trim()}
                >
                    {add.isPending && <Spinner size="sm" />}
                    {t(add.isPending ? 'review.conversion.addRule.saving' : 'review.conversion.addRule.save')}
                </Button>
            </div>
            <small className="po-add-rule-note">
                {t('review.conversion.addRule.note', { product: productName ?? '' })}
            </small>
            {message && (
                <p role="alert" className="po-line-conversion-error">
                    {message}
                </p>
            )}
        </form>
    );
}
