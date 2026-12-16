import { Pause, Play, RotateCcw } from 'lucide-react';
import { AppLogo } from '@/ui/components/app-logo';
import { APP_NAME } from '@/core/app-brand';
import narration from '../assets/narration.mp3';
import { duration } from '../home-content';
import type { Story } from '../use-story';
import { OpenAppLink } from './open-app-link';

const seconds = Math.round(duration);
const runtime = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');

export function StoryPlayButton({ story, hero = false }: { story: Story; hero?: boolean }) {
    const { playing, started, elapsed, toggle } = story;
    const done = elapsed >= duration;
    const label = playing ? 'Pause' : done ? 'Replay' : started ? 'Resume' : hero ? 'Watch Demo' : 'Play';
    const Icon = playing ? Pause : done ? RotateCcw : Play;
    return (
        <button
            className={hero ? 'landing-button hero-play' : 'story-play'}
            onClick={toggle}
            aria-label={label}
            title={hero ? undefined : label}
        >
            <Icon size={hero ? 18 : 21} fill={done ? 'none' : 'currentColor'} aria-hidden="true" />
            {hero && label}
            {hero && <span aria-hidden="true">{runtime}</span>}
        </button>
    );
}

export function StoryHeader({ story }: { story: Story }) {
    const { go, player, error, audioError, dismissError, finish, pause } = story;
    return (
        <header className="story-header">
            <div className="story-header-inner">
                <a
                    className="landing-brand"
                    href="/"
                    onClick={(e) => {
                        e.preventDefault();
                        go(0);
                    }}
                >
                    <AppLogo />
                    {APP_NAME}
                </a>
                <audio
                    ref={player}
                    src={narration}
                    preload="none"
                    onEnded={finish}
                    onPause={(e) => {
                        if (e.currentTarget.paused) pause();
                    }}
                    onError={audioError}
                />
                <OpenAppLink />
            </div>
            {error && (
                <div role="alert" className="audio-error">
                    {error}
                    <button onClick={dismissError}>Dismiss</button>
                </div>
            )}
        </header>
    );
}
