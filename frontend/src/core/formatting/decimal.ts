/** Drops a fraction that is all zeros and any trailing zeros after it: "100.000" -> "100", "18.50" -> "18.5". */
export function trimDecimal<T extends string | null>(value: T): T {
    if (value === null) return value;
    return (/^-?\d+\.\d+$/.test(value) ? value.replace(/\.?0+$/, '') : value) as T;
}
