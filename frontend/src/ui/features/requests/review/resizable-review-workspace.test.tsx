import { fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import i18next from 'i18next';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import translations from '../../../../../public/locales/en/common.json';
import { ResizableReviewWorkspace } from './resizable-review-workspace';
import { reviewSplit } from './review-split';

const i18n = i18next.createInstance();
beforeAll(async () => {
    await i18n.init({ lng: 'en', defaultNS: 'common', resources: { en: { common: translations } } });
});
beforeEach(() => {
    localStorage.clear();
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200);
});
afterEach(() => vi.restoreAllMocks());

function workspace() {
    return render(
        <I18nextProvider i18n={i18n}>
            <ResizableReviewWorkspace document={<div>PDF</div>}>
                <div>Form</div>
            </ResizableReviewWorkspace>
        </I18nextProvider>,
    );
}

describe('review panel size preference', () => {
    it('protects both minimum widths and disables resizing when they cannot fit', () => {
        expect(reviewSplit(1000, 0.05).pdfWidth).toBe(420);
        expect(reviewSplit(1000, 0.95).pdfWidth).toBe(508);
        expect(reviewSplit(900, 0.4).canResize).toBe(false);
    });
    it('persists keyboard adjustments, restores them after remounting and resets to 40 percent', () => {
        const first = workspace();
        const grip = screen.getByRole('separator', { name: 'Resize panels' });
        fireEvent.keyDown(grip, { key: 'ArrowRight' });
        const saved = localStorage.getItem('po.review.pdfRatio');
        expect(Number(saved)).toBeGreaterThan(0.4);
        const value = grip.getAttribute('aria-valuenow');
        first.unmount();
        workspace();
        const restored = screen.getByRole('separator');
        expect(restored).toHaveAttribute('aria-valuenow', value);
        fireEvent.keyDown(restored, { key: 'Home' });
        expect(restored).toHaveAttribute('aria-valuenow', '40');
        expect(localStorage.getItem('po.review.pdfRatio')).toBe('0.4');
    });
    it('ignores invalid stored preferences', () => {
        localStorage.setItem('po.review.pdfRatio', 'broken');
        workspace();
        expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow', '40');
    });
    it('clamps a drag at the form minimum and saves the released position', () => {
        workspace();
        const grip = screen.getByRole('separator');
        grip.setPointerCapture = vi.fn();
        grip.hasPointerCapture = vi.fn().mockReturnValue(true);
        grip.releasePointerCapture = vi.fn();
        // JSDOM does not supply PointerEvent's coordinates by default.
        const move = new Event('pointermove', { bubbles: true });
        Object.assign(move, { clientX: 5000, pointerId: 1 });
        fireEvent(grip, move);
        fireEvent.pointerUp(grip, { pointerId: 1 });
        expect(Number(localStorage.getItem('po.review.pdfRatio')) * 1188).toBeCloseTo(708);
    });
});
