import { MotionConfig, motion } from 'motion/react';
import { ArrowDown, ArrowLeft, ArrowRight, RotateCcw } from 'lucide-react';
import { AppCredit } from '@/ui/components/app-credit';
import { AppLogo } from '@/ui/components/app-logo';
import { StoryHeader, StoryPlayButton } from '../components/story-header';
import { StoryIllustration } from '../components/story-illustrations';
import { OpenAppLink } from '../components/open-app-link';
import { chapterStart, chapters, reviewStart, scenes, starts, duration } from '../home-content';
import { useStory } from '../use-story';
import '../home.css';
import '../illustrations.css';

function clock(time: number) {
    return Math.floor(time / 60) + ':' + String(Math.floor(time % 60)).padStart(2, '0');
}

export default function HomePage() {
    const story = useStory();
    const { index, go, playing, rail, stage } = story;
    const scene = scenes[index];
    const last = index === scenes.length - 1;
    const decision = index - reviewStart + 1;
    const review = chapters[scene.chapter] === 'Review';
    const seconds = Math.round((story.elapsed - starts[index]) * 1000) / 1000;
    const closing = last && (seconds >= 14.85 || (!playing && !seconds));
    return (
        <MotionConfig reducedMotion="user">
            <div className={'po-landing chapter-' + scene.chapter + (playing ? ' playing' : '')}>
                <a
                    className="landing-skip"
                    href="#landing-main"
                    onClick={(e) => {
                        e.preventDefault();
                        stage.current?.focus({ preventScroll: true });
                    }}
                >
                    Skip to content
                </a>
                <StoryHeader story={story} />
                <div ref={rail} className="story-rail" style={{ height: 100 + 65 * (scenes.length - 1) + 'svh' }}>
                    <main id="landing-main" ref={stage} tabIndex={-1} className="story-stage">
                        <div className="story-workspace">
                            <section className={'story-scene' + (closing ? ' closing' : '')}>
                                <motion.div
                                    key={closing ? 'end' : index}
                                    initial={{ opacity: 0, y: 8 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ duration: 0.3 }}
                                    className="story-copy"
                                    aria-live={playing ? 'off' : 'polite'}
                                >
                                    {closing ? <AppLogo /> : null}
                                    {index > 0 && !last && (
                                        <span className="story-section-name">
                                            {chapters[scene.chapter]}
                                            {review && '  /  ' + decision + ' of 7'}
                                        </span>
                                    )}
                                    {index === 0 ? (
                                        <h1>
                                            From messy
                                            <br /> purchase orders
                                            <br />{' '}
                                            <span>
                                                to structured
                                                <br /> sales orders.
                                            </span>
                                        </h1>
                                    ) : (
                                        <h2>{scene.title}</h2>
                                    )}
                                    <p>{scene.text}</p>
                                    {!index && (
                                        <div className="story-hero-actions">
                                            <StoryPlayButton story={story} hero />
                                            <button className="story-scroll" onClick={() => go(1)}>
                                                <ArrowDown />
                                                Scroll to explore
                                            </button>
                                        </div>
                                    )}
                                    {closing && <OpenAppLink />}
                                </motion.div>
                                {!closing && (
                                    <div className="story-art">
                                        <StoryIllustration
                                            index={index}
                                            go={go}
                                            seconds={seconds}
                                            guided={playing || seconds > 0}
                                        />
                                    </div>
                                )}
                            </section>
                            <div className="tour-timeline" role="group" aria-label="Playback controls">
                                <StoryPlayButton story={story} />
                                <span>{clock(story.elapsed)}</span>
                                <input
                                    type="range"
                                    aria-label="Walkthrough position"
                                    aria-valuetext={clock(story.elapsed)}
                                    min={0}
                                    max={duration}
                                    step={0.1}
                                    value={story.elapsed}
                                    style={{ backgroundSize: (100 * story.elapsed) / duration + '% 100%' }}
                                    onChange={(event) => story.seek(Number(event.target.value))}
                                />
                                <span>{clock(duration)}</span>
                            </div>
                            <div className="story-navigation">
                                <nav aria-label="Story chapters">
                                    {chapters.map((name, i) => (
                                        <button
                                            key={name}
                                            onClick={() => go(chapterStart(name))}
                                            aria-current={scene.chapter === i ? 'step' : undefined}
                                        >
                                            <span>0{i + 1}</span>
                                            {name}
                                        </button>
                                    ))}
                                </nav>
                                <div className="story-arrows">
                                    <span className="story-count">
                                        {String(index + 1).padStart(2, '0')} / {scenes.length}
                                    </span>
                                    <button aria-label="Previous scene" disabled={!index} onClick={() => go(index - 1)}>
                                        <ArrowLeft />
                                    </button>
                                    <button
                                        aria-label={last ? 'Restart story' : 'Next scene'}
                                        onClick={() => go(last ? 0 : index + 1)}
                                    >
                                        {last ? <RotateCcw /> : <ArrowRight />}
                                    </button>
                                </div>
                            </div>
                        </div>
                        {closing && <AppCredit />}
                    </main>
                </div>
            </div>
        </MotionConfig>
    );
}
