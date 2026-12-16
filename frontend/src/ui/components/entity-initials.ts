/** Computes initials from a real business name, not from a generated customer identity. */
export function getEntityInitials(value: string | null | undefined): string | null {
    const words =
        value
            ?.trim()
            .split(/\s+/u)
            .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ''))
            .filter(Boolean) ?? [];

    if (words.length === 0) return null;
    if (words.length === 1) return Array.from(words[0]).slice(0, 2).join('').toLocaleUpperCase();
    return (Array.from(words[0])[0] + Array.from(words[1])[0]).toLocaleUpperCase();
}
