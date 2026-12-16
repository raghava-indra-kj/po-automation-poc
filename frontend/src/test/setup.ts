import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';

// findBy and waitFor give up after 1 s by default, which is too short when many test files render in parallel.
configure({ asyncUtilTimeout: 10_000 });

// jsdom does not implement media queries; HeroUI's toast region reads this browser API.
Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string): MediaQueryList => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
    }),
});

// Layout measurements are verified in the browser; jsdom has no resize observation.
globalThis.ResizeObserver = class implements ResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
};
