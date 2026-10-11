export const REVIEW_SPLIT_STORAGE_KEY = 'po.review.pdfRatio';
export const DEFAULT_REVIEW_RATIO = 0.4;
export const REVIEW_DIVIDER_WIDTH = 12;
export const PDF_MIN_WIDTH = 420;
export const FORM_MIN_WIDTH = 480;

/** Keep the preference separate from the temporary limits imposed by a smaller container. */
export function reviewSplit(width: number, ratio: number) {
    const available = Math.max(0, width - REVIEW_DIVIDER_WIDTH);
    const canResize = available >= PDF_MIN_WIDTH + FORM_MIN_WIDTH;
    const pdfWidth = canResize
        ? Math.max(PDF_MIN_WIDTH, Math.min(available - FORM_MIN_WIDTH, available * ratio))
        : available * ratio;
    return { available, canResize, pdfWidth };
}
