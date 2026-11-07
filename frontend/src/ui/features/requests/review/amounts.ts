import type { POItem } from '@/infra/api/po-automation/contracts/common';

/**
 * The same arithmetic as the server, on exact decimals: each line amount is quantity × unit price,
 * each line's tax is its amount × its own rate, both rounded half up to paise, then added up.
 */

function units(value: string | null, places: number): bigint | null {
    if (value === null) return null;
    const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value.trim());
    if (!match) return null;
    const [, sign, whole, fraction = ''] = match;
    if (fraction.length > places) return null;
    const scaled = BigInt(whole + fraction.padEnd(places, '0'));
    return sign ? -scaled : scaled;
}

function roundHalfUp(value: bigint, divisor: bigint): bigint {
    const negative = value < 0n;
    const magnitude = negative ? -value : value;
    const rounded = (magnitude + divisor / 2n) / divisor;
    return negative ? -rounded : rounded;
}

function paiseText(paise: bigint): string {
    const negative = paise < 0n;
    const magnitude = negative ? -paise : paise;
    const text = `${magnitude / 100n}.${(magnitude % 100n).toString().padStart(2, '0')}`;
    return negative ? `-${text}` : text;
}

function linePaise(quantity: string | null, unitPrice: string | null): bigint | null {
    const qty = units(quantity, 3);
    const price = units(unitPrice, 4);
    if (qty === null || price === null) return null;
    // 3 + 4 decimal places, rounded to 2.
    return roundHalfUp(qty * price, 100_000n);
}

function taxPaise(amount: bigint, taxRate: string | null): bigint | null {
    const rate = units(taxRate, 4);
    if (rate === null) return null;
    // Paise × rate with 4 decimals, divided by 100 for the percentage.
    return roundHalfUp(amount * rate, 1_000_000n);
}

/** The calculated line amount, or null while quantity or price is missing or not a number. */
export function calculateLineAmount(quantity: string | null, unitPrice: string | null): string | null {
    const paise = linePaise(quantity, unitPrice);
    return paise === null ? null : paiseText(paise);
}

export type CalculatedTotals = { subtotal: string; taxAmount: string; grandTotal: string } | null;

/** The order totals, or null (incomplete) while any line lacks a quantity, a price or a tax rate. */
export function calculateTotals(items: POItem[]): CalculatedTotals {
    if (items.length === 0) return null;
    let subtotal = 0n;
    let tax = 0n;
    for (const item of items) {
        const amount = linePaise(item.quantity, item.unitPrice);
        if (amount === null) return null;
        const lineTax = taxPaise(amount, item.taxRate);
        if (lineTax === null) return null;
        subtotal += amount;
        tax += lineTax;
    }
    return { subtotal: paiseText(subtotal), taxAmount: paiseText(tax), grandTotal: paiseText(subtotal + tax) };
}

/** Absolute difference between monetary totals, using exact paise. */
export function absoluteAmountDifference(left: string, right: string): string | null {
    const a = units(left, 2);
    const b = units(right, 2);
    if (a === null || b === null) return null;
    const difference = a - b;
    return paiseText(difference < 0n ? -difference : difference);
}
