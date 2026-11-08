export const APP_CURRENCY = 'INR' as const;
const integerFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

type RoundedINR = { sign: string; rupees: string; fraction: string };

/** Round a wire decimal to `digits` places without a floating-point conversion; `null` if it is not a number. */
function roundINR(amount: string, digits: number): RoundedINR | null {
    const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(amount);
    if (!match) return null;
    const [, sign, integer, fraction = ''] = match;
    const scale = 10n ** BigInt(digits);
    let scaled = BigInt(integer) * scale + BigInt(fraction.padEnd(digits, '0').slice(0, digits) || '0');
    if (Number(fraction[digits] ?? '0') >= 5) scaled += 1n;
    return {
        sign,
        rupees: `₹${integerFormat.format(scaled / scale)}`,
        fraction: digits === 0 ? '' : (scaled % scale).toString().padStart(digits, '0'),
    };
}

/** Format wire decimals as INR without losing precision through a floating-point conversion. */
export function formatINRAmount(amount: string | null, maximumFractionDigits: 2 | 4 = 2): string {
    if (amount === null) return '—';
    const significant = (/\.(\d+)$/.exec(amount)?.[1] ?? '').replace(/0+$/, '').length;
    // A whole amount shows no decimals; any fraction shows two, or more where the value needs them (up to the limit).
    const digits = significant === 0 ? 0 : Math.max(2, Math.min(maximumFractionDigits, significant));
    const rounded = roundINR(amount, digits);
    if (!rounded) return `${amount} ${APP_CURRENCY}`;
    return `${rounded.sign}${rounded.rupees}${rounded.fraction ? `.${rounded.fraction}` : ''}`;
}

/** An INR amount split into rupees and two-digit paise (always shown, even when zero), for money summaries. */
export function formatINRParts(amount: string): { rupees: string; paise: string } | null {
    const rounded = roundINR(amount, 2);
    return rounded ? { rupees: `${rounded.sign}${rounded.rupees}`, paise: rounded.fraction } : null;
}
