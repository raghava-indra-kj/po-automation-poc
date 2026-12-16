import { useCallback, useEffect, useRef, useState } from 'react';
import { duration, sceneAt, scenes, starts } from './home-content';

export function useStory() {
    const rail = useRef<HTMLDivElement>(null);
    const stage = useRef<HTMLElement>(null);
    const [index, setIndex] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [started, setStarted] = useState(false);
    const [elapsed, setElapsed] = useState(0);
    const [error, setError] = useState('');
    const player = useRef<HTMLAudioElement>(null);
    const current = useRef(0);

    const pause = useCallback(() => {
        setPlaying(false);
        if (player.current && !player.current.paused) player.current.pause();
    }, []);

    const sync = useCallback((time: number) => {
        setElapsed(time);
        const next = sceneAt(time);
        current.current = next;
        setIndex(next);
    }, []);

    const align = useCallback((next: number) => {
        if (!rail.current || !stage.current) return;
        const distance = rail.current.offsetHeight - stage.current.offsetHeight;
        window.scrollTo({ top: Math.round((distance * next) / (scenes.length - 1)), behavior: 'instant' });
    }, []);

    const go = useCallback(
        (next: number, offset = 0) => {
            pause();
            const target = Math.min(scenes.length - 1, Math.max(next, 0));
            sync(starts[target] + offset);
            align(target);
        },
        [align, pause, sync],
    );

    useEffect(() => {
        const readScroll = () => {
            if (!rail.current || !stage.current) return;
            const distance = rail.current.offsetHeight - stage.current.offsetHeight;
            if (distance <= 0) return;
            const position = (window.scrollY / distance) * (scenes.length - 1);
            const next = Math.min(scenes.length - 1, Math.max(0, Math.round(position)));
            // Programmatic alignment lands at the scene centre. Scrolling past
            // it previews the confirmed decision before moving to the next item.
            const scene = scenes[next];
            const offset = position - next;
            if (scene.id === 'decision' && Math.abs(offset) > 0.01) {
                pause();
                sync(starts[next] + (offset >= 0.12 ? scene.applyAt : 0));
                return;
            }
            if (next !== current.current) {
                pause();
                sync(starts[next]);
            }
        };
        const resize = () => align(current.current);
        const visibility = () => {
            if (document.hidden) pause();
        };
        const keys = (e: KeyboardEvent) => {
            if (e.altKey || e.ctrlKey || e.metaKey || e.target instanceof HTMLInputElement) return;
            if (e.key === 'Escape') pause();
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault();
                go(current.current + (e.key === 'ArrowRight' ? 1 : -1));
            }
        };
        readScroll();
        window.addEventListener('scroll', readScroll, { passive: true });
        window.addEventListener('wheel', pause, { passive: true });
        window.addEventListener('touchmove', pause, { passive: true });
        window.addEventListener('resize', resize);
        window.addEventListener('keydown', keys);
        document.addEventListener('visibilitychange', visibility);
        return () => {
            window.removeEventListener('scroll', readScroll);
            window.removeEventListener('wheel', pause);
            window.removeEventListener('touchmove', pause);
            window.removeEventListener('resize', resize);
            window.removeEventListener('keydown', keys);
            document.removeEventListener('visibilitychange', visibility);
        };
    }, [align, go, pause, sync]);

    useEffect(() => {
        const audio = player.current;
        return () => {
            if (audio && !audio.paused) audio.pause();
        };
    }, []);

    function seek(time: number) {
        const target = Math.min(duration, Math.max(0, time));
        if (playing && player.current) player.current.currentTime = target;
        sync(target);
        align(current.current);
    }

    function audioError() {
        pause();
        setError('Unable to play narration. Try again or scroll through the story.');
    }

    function toggle() {
        const audio = player.current;
        if (!audio) return;
        if (playing) {
            pause();
            return;
        }
        setError('');
        if (audio.error) audio.load();
        const time = elapsed >= duration ? 0 : elapsed;
        sync(time);
        align(current.current);
        audio.currentTime = time;
        setStarted(true);
        setPlaying(true);
        void audio.play().catch((err) => {
            if (err.name !== 'AbortError') audioError();
        });
    }

    function finish() {
        setPlaying(false);
        sync(duration);
        align(scenes.length - 1);
    }

    // Follow the recording so buffering never advances the visuals on its own.
    useEffect(() => {
        const audio = player.current;
        if (!playing || !audio) return;
        const timer = window.setInterval(() => {
            if (audio.ended || audio.paused || audio.seeking) return;
            const time = Math.min(duration, audio.currentTime);
            const next = sceneAt(time);
            if (next !== current.current) align(next);
            sync(time);
        }, 60);
        return () => window.clearInterval(timer);
    }, [playing, align, sync]);

    return {
        rail,
        stage,
        player,
        index,
        playing,
        started,
        elapsed,
        go,
        seek,
        toggle,
        finish,
        error,
        audioError,
        dismissError: () => setError(''),
        pause,
    };
}

export type Story = ReturnType<typeof useStory>;
