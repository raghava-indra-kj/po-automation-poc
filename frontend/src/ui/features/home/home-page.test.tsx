import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import {
    chapterStart,
    sceneIndex,
    sceneLength,
    decisions,
    duration,
    starts,
    scenes,
    sceneAt,
    reviewStart,
} from './home-content';
import HomePage from './pages/home-page';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

function openHome() {
    return render(
        <MemoryRouter>
            <HomePage />
        </MemoryRouter>,
    );
}

describe('Purchase order walkthrough', () => {
    beforeEach(() => {
        vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('uses one timeline for all 24 scenes and spells out the software name in the story', () => {
        expect(scenes).toHaveLength(24);
        expect(starts).toHaveLength(scenes.length);
        expect(duration).toBeCloseTo(348.1);
        expect(scenes[sceneIndex('software')].text).toContain('Our Purchase Order Automation Software');
        for (const scene of scenes) expect(scene.title + ' ' + scene.text).not.toMatch(/\bPO\b/);
        starts.forEach((start, index) => {
            expect(sceneAt(start)).toBe(index);
            expect(sceneAt(start + sceneLength(index) - 0.01)).toBe(index);
        });
        expect(sceneAt(duration)).toBe(scenes.length - 1);
    });

    const next = () => fireEvent.keyDown(window, { key: 'ArrowRight' });
    const chapter = (name: string) => fireEvent.click(within(screen.getByRole('navigation')).getByText(name));

    it('keeps the same order through receipt, processing, review and the customer email', () => {
        openHome();
        expect(screen.getByRole('link', { name: 'Open App' })).toHaveAttribute('href', '/requests');
        chapter('Receive');
        expect(screen.getByText('PO-20261216-002.pdf')).toBeVisible();
        next();
        expect(screen.getByText('We received your purchase order')).toBeVisible();
        next();
        expect(screen.getByText('Processing')).toBeVisible();
        next();
        fireEvent.click(screen.getByRole('button', { name: 'Review' }));
        const workspace = document.querySelector('.tour-workspace');
        expect(screen.getByText('Extracted details')).toBeVisible();
        next();
        expect(screen.getAllByText('Linked')).toHaveLength(2);
        next();
        expect(screen.getByText('6 exceptions left')).toBeVisible();
        next();
        expect(within(screen.getByRole('table')).getAllByRole('rowheader')).toHaveLength(6);
        fireEvent.click(screen.getByRole('button', { name: 'Return to products' }));
        expect(screen.queryByRole('table')).toBeNull();
        expect(document.querySelector('.tour-workspace')).toBe(workspace);
    });

    it('walks through all six decisions, mapping and removal, then checks terms before acceptance', () => {
        openHome();
        chapter('Review');
        const workspace = document.querySelector('.tour-workspace');
        fireEvent.click(screen.getByRole('button', { name: 'Next item' }));
        for (const [i, choice] of decisions.entries()) {
            fireEvent.click(screen.getByRole('button', { name: choice.action }));
            if (i === 4) fireEvent.click(screen.getByRole('button', { name: 'Link product' }));
            if (i === 5) fireEvent.click(screen.getByRole('button', { name: 'Confirm removal' }));
            expect(screen.getByText('Reviewed')).toBeVisible();
            expect(screen.getByText('Reviewed').parentElement).toHaveTextContent(choice.after);
            expect(document.querySelector('.tour-workspace')).toBe(workspace);
            fireEvent.click(screen.getByRole('button', { name: 'Next item' }));
        }
        expect(screen.getByText('₹14,335.50')).toBeVisible();
        expect(screen.getByText('₹11,894.40')).toBeVisible();
        fireEvent.click(screen.getByRole('button', { name: 'Review terms' }));
        expect(screen.getByText('24 Dec 2026')).toBeVisible();
        fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
        expect(screen.getByText('Order confirmation emailed to Priya')).toBeVisible();
        fireEvent.click(screen.getByRole('button', { name: 'Open accepted order' }));
        expect(screen.getByText('20 pieces')).toBeVisible();
        fireEvent.click(screen.getByText('Sync with ERP'));
        expect(screen.getByText('Ready to sync')).toBeVisible();
        next();
        expect(screen.getByAltText('Sentiacare')).toBeVisible();
        fireEvent.click(screen.getByRole('button', { name: 'Restart story' }));
        expect(screen.getByRole('heading', { level: 1 })).toBeVisible();
    });

    it('links the accepted order back to the original request', () => {
        openHome();
        chapter('Sync');
        fireEvent.click(screen.getByText('View request'));
        expect(screen.getByText('Extracted details')).toBeVisible();
    });

    function openPlayer() {
        vi.useFakeTimers();
        const { container, unmount } = openHome();
        const audio = container.querySelector('audio')!;
        let paused = true;
        vi.spyOn(audio, 'paused', 'get').mockImplementation(() => paused);
        vi.spyOn(audio, 'play').mockImplementation(async () => {
            paused = false;
        });
        vi.spyOn(audio, 'pause').mockImplementation(() => {
            paused = true;
        });
        return { audio, unmount };
    }

    it('introduces the rule before the proposal and applies each change at the spoken cue', () => {
        const { audio } = openPlayer();
        fireEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'Watch Demo' }));
        const seek = (time: number) => {
            audio.currentTime = time;
            act(() => vi.advanceTimersByTime(100));
        };
        expect(audio.playbackRate).toBe(1);
        seek(starts[reviewStart + 2] + 1);
        expect(screen.queryByText('20 pieces × ₹60')).toBeNull();
        seek(starts[reviewStart + 2] + 9);
        expect(screen.getByText('10 pieces per box')).toBeVisible();
        seek(starts[reviewStart + 2] + 14);
        expect(screen.queryByText('20 pieces × ₹60')).toBeNull();
        seek(starts[reviewStart + 2] + 16);
        expect(screen.getByText('20 pieces × ₹60')).toBeVisible();
        for (const [i, choice] of decisions.entries()) {
            const cue = starts[reviewStart + i + 1] + choice.applyAt;
            seek(cue - 0.3);
            expect(screen.queryByText('Reviewed')).toBeNull();
            seek(cue);
            expect(screen.getByText('Reviewed')).toBeVisible();
        }
    });

    it('seeks within the playing track and restores the product state', () => {
        const { audio } = openPlayer();
        fireEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'Watch Demo' }));
        const slider = screen.getByRole('slider');
        fireEvent.change(slider, { target: { value: String(starts[reviewStart + 5] + 3) } });
        expect(audio.currentTime).toBeCloseTo(starts[reviewStart + 5] + 3);
        expect(screen.getByText('Map to existing product')).toBeVisible();
        fireEvent.change(slider, { target: { value: String(starts[reviewStart + 5] + 8) } });
        expect(screen.getByText('Link product')).toBeVisible();
        fireEvent.change(slider, { target: { value: String(starts[reviewStart + 2] + 5) } });
        expect(screen.getByText('Confirm conversion')).toBeVisible();
        expect(screen.queryByText('Link product')).toBeNull();
    });

    it('shows the correction while scrolling and reverses it when scrolling back', () => {
        const { container } = openHome();
        Object.defineProperty(container.querySelector('.story-rail'), 'offsetHeight', { value: scenes.length * 100 });
        Object.defineProperty(container.querySelector('.story-stage'), 'offsetHeight', { value: 100 });
        const scrollTo = (offset: number) => {
            vi.stubGlobal('scrollY', (reviewStart + 2) * 100 + offset);
            fireEvent.scroll(window);
        };
        scrollTo(-20);
        expect(screen.getByText('Confirm conversion')).toBeVisible();
        scrollTo(25);
        expect(screen.getByText('Reviewed')).toBeVisible();
        expect(screen.getByText('20 pieces × ₹60')).toBeVisible();
        scrollTo(-15);
        expect(screen.getByText('Confirm conversion')).toBeVisible();
    });

    it('keeps playback beside the timeline across scene changes', () => {
        const { audio } = openPlayer();
        const controls = within(screen.getByRole('group', { name: 'Playback controls' }));
        expect(controls.getByRole('slider')).toBeVisible();
        expect(within(screen.getByRole('banner')).queryByRole('button')).toBeNull();
        expect(document.querySelectorAll('audio')).toHaveLength(1);
        const button = controls.getByRole('button', { name: 'Play' });
        fireEvent.click(screen.getByRole('button', { name: 'Watch Demo' }));
        expect(button).toHaveAccessibleName('Pause');
        fireEvent.click(button);
        expect(audio.paused).toBe(true);
        expect(button).toHaveAccessibleName('Resume');
        fireEvent.click(button);
        audio.currentTime = starts[1] + 0.1;
        act(() => vi.advanceTimersByTime(120));
        expect(screen.getByRole('button', { name: 'Pause' })).toBe(button);
        expect(button).toBeVisible();
    });

    it('plays the embedded track only on request and stays on the current scene during buffering', () => {
        const { audio, unmount } = openPlayer();
        expect(audio.src).toContain('narration.mp3');
        expect(audio.play).not.toHaveBeenCalled();
        expect(screen.queryByLabelText(/Narration settings|Narration file/)).toBeNull();
        fireEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'Watch Demo' }));
        act(() => vi.advanceTimersByTime(20000));
        expect(screen.getByRole('heading', { level: 1 })).toBeVisible();
        audio.currentTime = starts[sceneIndex('differences')] + 3;
        act(() => vi.advanceTimersByTime(120));
        expect(screen.getByText('Email sent to Priya')).toBeInTheDocument();
        audio.currentTime = starts[reviewStart + 2];
        act(() => vi.advanceTimersByTime(120));
        expect(screen.getByText('Confirm conversion')).toBeInTheDocument();
        unmount();
        expect(audio.pause).toHaveBeenCalled();
    });

    it('applies each illustrated decision to the running total and restores the prior line when seeking', () => {
        const { audio } = openPlayer();
        fireEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'Watch Demo' }));
        const seek = (index: number, fraction: number) => {
            audio.currentTime = starts[index] + fraction * sceneLength(index);
            act(() => vi.advanceTimersByTime(120));
        };
        const totals = ['14,311.90', '14,311.90', '14,164.40', '14,254.40', '14,254.40', '11,894.40'];
        for (const [i, total] of totals.entries()) {
            seek(reviewStart + i + 1, 0.9);
            expect(screen.getByText('₹' + total)).toBeVisible();
        }
        expect(screen.getByText('All resolved')).toBeVisible();
        seek(reviewStart + 1, 0.2);
        expect(screen.getByText('₹14,335.50')).toBeVisible();
        expect(screen.getByText('6 exceptions left')).toBeVisible();
    });

    it('pauses on manual input, seeks to the selected scene and offers replay when audio ends', () => {
        const { audio } = openPlayer();
        fireEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'Watch Demo' }));
        audio.currentTime = starts[1] + 1;
        act(() => vi.advanceTimersByTime(120));
        expect(screen.getByText(/Every order takes another round of typing/)).toBeInTheDocument();
        fireEvent.wheel(window);
        expect(audio.paused).toBe(true);
        fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
        expect(audio.currentTime).toBe(starts[1] + 1);
        fireEvent.click(within(screen.getByRole('navigation')).getByText('Sync'));
        expect(audio.paused).toBe(true);
        fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
        expect(audio.currentTime).toBe(starts[chapterStart('Sync')]);
        fireEvent.ended(audio);
        expect(screen.getByRole('contentinfo')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Replay' }));
        expect(audio.currentTime).toBe(0);
        expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    });

    it('keeps manual navigation available when the recording fails', () => {
        const { audio } = openPlayer();
        fireEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'Watch Demo' }));
        fireEvent.error(audio);
        expect(screen.getByRole('alert')).toHaveTextContent('Try again or scroll');
        fireEvent.click(screen.getByText('Dismiss'));
        fireEvent.click(screen.getByRole('button', { name: 'Next scene' }));
        expect(screen.getByText(/Every order takes another round of typing/)).toBeVisible();
    });
});
