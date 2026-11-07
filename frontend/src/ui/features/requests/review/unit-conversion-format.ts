import type { TFunction } from 'i18next';
import { formatINRAmount } from '@/core/formatting/currency';
import { formatRequestQuantity } from '../requests-format';

const countableUnits = ['tube', 'carton', 'bottle', 'can', 'cartridge', 'case', 'box', 'pack', 'piece'] as const;

export function conversionUnitLabel(t: TFunction<'common'>, unit: string, count = 1) {
    const name = countableUnits.find((candidate) => candidate === unit.toLowerCase());
    return name ? t(`review.conversion.units.${name}`, { count }) : unit;
}

export function formatConversionValues(
    t: TFunction<'common'>,
    quantity: string,
    unit: string,
    price: string | null,
    confirmedBasis = true,
) {
    const amount = formatRequestQuantity(quantity, conversionUnitLabel(t, unit, Number(quantity)));
    return price === null
        ? amount
        : t(confirmedBasis ? 'review.conversion.quotedValues' : 'review.conversion.unverifiedQuote', {
              quantity: amount,
              price: formatINRAmount(price, 4),
              unit: conversionUnitLabel(t, unit),
          });
}

/** "2 BAG" or "50 KG", with a known unit written out ("2 cartons"). */
export function formatConversionAmount(t: TFunction<'common'>, quantity: string, unit: string) {
    return formatRequestQuantity(quantity, conversionUnitLabel(t, unit, Number(quantity)));
}

/** One short line: "2 BAG · ₹12,500 each". */
export function formatConversionLine(
    t: TFunction<'common'>,
    quantity: string,
    unit: string,
    price: string | null,
    confirmedBasis = true,
) {
    const amount = formatConversionAmount(t, quantity, unit);
    if (price === null) return amount;
    return confirmedBasis
        ? t('review.conversion.eachLine', { quantity: amount, price: formatINRAmount(price, 4) })
        : t('review.conversion.unverifiedQuote', { quantity: amount, price: formatINRAmount(price, 4) });
}
