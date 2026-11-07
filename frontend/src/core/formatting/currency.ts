export const APP_CURRENCY = 'INR' as const;
const integerFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/** Format wire decimals as INR without losing precision through a floating-point conversion. */
export function formatINRAmount(amount: string | null, maximumFractionDigits: 2 | 4 = 2): string {
    if (amount === null) return '—';
    const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(amount);
    if (!match) return `${amount} ${APP_CURRENCY}`;
    const [, sign, integer, fraction = ''] = match;
    const significant = fraction.replace(/0+$/, '').length;
    // A whole amount shows no decimals; any fraction shows two, or more where the value needs them (up to the limit).
    const digits = significant === 0 ? 0 : Math.max(2, Math.min(maximumFractionDigits, significant));
    const scale = 10n ** BigInt(digits);
    let scaled = BigInt(integer) * scale + BigInt(fraction.padEnd(digits, '0').slice(0, digits));
    if (Number(fraction[digits] ?? '0') >= 5) scaled += 1n;
    const whole = integerFormat.format(scaled / scale);
    if (digits === 0) return `${sign}₹${whole}`;
    const decimal = (scaled % scale).toString().padStart(digits, '0');
    return `${sign}₹${whole}.${decimal}`;
}
