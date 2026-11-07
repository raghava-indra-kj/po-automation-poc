import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MoveHorizontal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';

import {
    REVIEW_SPLIT_STORAGE_KEY as STORAGE_KEY,
    DEFAULT_REVIEW_RATIO as DEFAULT_RATIO,
    REVIEW_DIVIDER_WIDTH as DIVIDER_WIDTH,
    PDF_MIN_WIDTH,
    FORM_MIN_WIDTH,
    reviewSplit,
} from './review-split';

function savedRatio(storageKey: string, defaultRatio: number): number {
    try {
        const stored = localStorage.getItem(storageKey);
        const ratio = stored === null ? defaultRatio : Number(stored);
        return Number.isFinite(ratio) && ratio > 0 && ratio < 1 ? ratio : defaultRatio;
    } catch {
        return defaultRatio;
    }
}

export function ResizableReviewWorkspace({
    document,
    children,
    documentSide = 'start',
    storageKey = STORAGE_KEY,
    className = '',
    maximizeDocumentOnOpen = false,
    defaultRatio = DEFAULT_RATIO,
    toolbar,
    secondaryPanelLabel,
}: {
    document: ReactNode;
    children: ReactNode;
    documentSide?: 'start' | 'end';
    storageKey?: string;
    className?: string;
    maximizeDocumentOnOpen?: boolean;
    defaultRatio?: number;
    toolbar?: ReactNode;
    secondaryPanelLabel?: string;
}) {
    const { t } = useTranslation(commonNamespace);
    const cardRef = useRef<HTMLDivElement>(null);
    const [ratio, setRatio] = useState(() => savedRatio(storageKey, defaultRatio));
    const preference = useRef(ratio);
    const previousStorageKey = useRef(storageKey);
    const [width, setWidth] = useState(0);
    const [resizing, setResizing] = useState(false);
    const split = reviewSplit(width, ratio);
    const documentVisible = Boolean(document);
    const resetRatio = maximizeDocumentOnOpen ? 1 : defaultRatio;

    useLayoutEffect(() => {
        const keyChanged = previousStorageKey.current !== storageKey;
        previousStorageKey.current = storageKey;
        if (documentVisible && maximizeDocumentOnOpen) {
            // The split clamps this to the data pane's minimum width as the workspace changes size.
            preference.current = 1;
            setRatio(1);
        } else if (keyChanged) {
            const next = savedRatio(storageKey, defaultRatio);
            preference.current = next;
            setRatio(next);
        }
    }, [documentVisible, maximizeDocumentOnOpen, storageKey, defaultRatio]);

    useEffect(() => {
        const card = cardRef.current;
        if (!card) return;
        const measure = () => setWidth(card.clientWidth);
        measure();
        if (typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(measure);
        observer.observe(card);
        return () => observer.disconnect();
    }, []);

    function updateRatio(next: number, persist = false) {
        preference.current = next;
        setRatio(next);
        if (persist) {
            try {
                localStorage.setItem(storageKey, String(next));
            } catch {
                // The layout still works for this session if browser storage is unavailable.
            }
        }
    }

    function resizeTo(pixels: number, persist = false) {
        if (!split.canResize) return;
        const bounded = Math.max(PDF_MIN_WIDTH, Math.min(split.available - FORM_MIN_WIDTH, pixels));
        updateRatio(bounded / split.available, persist);
    }

    const percentage = Math.round((width ? split.pdfWidth / (split.available || 1) : ratio) * 100);
    const style = { '--review-pdf-width': width ? `${split.pdfWidth}px` : `${defaultRatio * 100}%` } as CSSProperties;
    return (
        <div className={`po-review-workspace ${className}`}>
            {toolbar}
            <div
                ref={cardRef}
                className="po-review-workspace-card"
                style={style}
                data-resizing={resizing || undefined}
                data-document-side={documentSide}
                data-preview={Boolean(document)}
            >
                {document}
                <div
                    className="po-review-splitter"
                    hidden={!document}
                    role="separator"
                    aria-label={t('review.layout.resize')}
                    aria-orientation="vertical"
                    aria-valuemin={split.canResize ? Math.round((PDF_MIN_WIDTH / split.available) * 100) : 0}
                    aria-valuemax={
                        split.canResize ? Math.round(((split.available - FORM_MIN_WIDTH) / split.available) * 100) : 100
                    }
                    aria-valuenow={percentage}
                    aria-valuetext={
                        secondaryPanelLabel
                            ? t('review.layout.panelRatio', { panel: secondaryPanelLabel, percent: percentage })
                            : t('review.layout.ratio', { pdf: percentage })
                    }
                    tabIndex={0}
                    title={t('review.layout.resizeHint')}
                    onPointerDown={(event) => {
                        if (!split.canResize || event.button !== 0) return;
                        event.preventDefault();
                        event.currentTarget.focus();
                        event.currentTarget.setPointerCapture(event.pointerId);
                        setResizing(true);
                    }}
                    onPointerMove={(event) => {
                        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                        const left = cardRef.current!.getBoundingClientRect().left;
                        const pixels = event.clientX - left - DIVIDER_WIDTH / 2;
                        resizeTo(documentSide === 'end' ? split.available - pixels : pixels);
                    }}
                    onPointerUp={(event) => {
                        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                        event.currentTarget.releasePointerCapture(event.pointerId);
                        updateRatio(preference.current, true);
                        setResizing(false);
                    }}
                    onLostPointerCapture={() => setResizing(false)}
                    onDoubleClick={() => updateRatio(resetRatio, true)}
                    onKeyDown={(event) => {
                        if (event.key === 'Home') {
                            event.preventDefault();
                            updateRatio(resetRatio, true);
                        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                            event.preventDefault();
                            const step = event.shiftKey ? 48 : 16;
                            const direction = event.key === 'ArrowRight' ? 1 : -1;
                            resizeTo(split.pdfWidth + direction * step * (documentSide === 'end' ? -1 : 1), true);
                        }
                    }}
                >
                    <span className="po-review-splitter-grip">
                        <MoveHorizontal size={16} aria-hidden="true" />
                    </span>
                </div>
                {children}
            </div>
        </div>
    );
}
