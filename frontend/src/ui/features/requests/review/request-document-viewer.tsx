import { type ReactNode, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Button, Spinner, Tooltip } from '@heroui/react';
import { ChevronLeft, ChevronRight, ExternalLink, X, ZoomIn, ZoomOut } from 'lucide-react';
import { FaFilePdf } from 'react-icons/fa6';
import { Document, Page, pdfjs } from 'react-pdf';
import { useTranslation } from 'react-i18next';
import type { RequestDetails } from '@/infra/api/po-automation/contracts/requests';
import { originalRequestDocumentUrl } from '@/infra/api/po-automation/documents';
import { commonNamespace } from '@/infra/i18n/namespaces';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
const pdfOptions = {
    cMapUrl: `${import.meta.env.BASE_URL}pdfjs/cmaps/`,
    standardFontDataUrl: `${import.meta.env.BASE_URL}pdfjs/standard_fonts/`,
    wasmUrl: `${import.meta.env.BASE_URL}pdfjs/wasm/`,
};

const OfficeDocumentViewer = lazy(() => import('./office-document-viewer'));

export function RequestDocumentViewer({
    request,
    showFilename = true,
    onClose,
}: {
    request: RequestDetails;
    showFilename?: boolean;
    onClose?: () => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const filename = request.document.originalFilename?.toLowerCase() ?? '';
    const mime = request.document.mimeType ?? '';
    const isOffice =
        /\.(docx|xlsx)$/.test(filename) || mime.includes('wordprocessingml') || mime.includes('spreadsheetml');
    if (isOffice)
        return (
            <Suspense
                fallback={
                    <div className="po-review-pdf-message" role="status">
                        <Spinner size="sm" />
                        {t('review.document.loadingOffice')}
                    </div>
                }
            >
                <OfficeDocumentViewer
                    key={request.reference}
                    request={request}
                    showFilename={showFilename}
                    onClose={onClose}
                />
            </Suspense>
        );
    return <PDFDocumentViewer key={request.id} request={request} showFilename={showFilename} onClose={onClose} />;
}

function PDFControl({
    label,
    children,
    disabled,
    onPress,
    iconOnly = true,
    autoFocus = false,
}: {
    label: string;
    children: ReactNode;
    disabled?: boolean;
    onPress: () => void;
    iconOnly?: boolean;
    autoFocus?: boolean;
}) {
    return (
        <Tooltip delay={250}>
            <Button
                isIconOnly={iconOnly}
                className={iconOnly ? 'po-review-pdf-icon-control' : 'po-review-pdf-fit-control'}
                size="sm"
                variant="ghost"
                aria-label={label}
                isDisabled={disabled}
                autoFocus={autoFocus}
                onPress={onPress}
            >
                {children}
            </Button>
            <Tooltip.Content>{label}</Tooltip.Content>
        </Tooltip>
    );
}

function PDFDocumentViewer({
    request,
    showFilename,
    onClose,
}: {
    request: RequestDetails;
    showFilename: boolean;
    onClose?: () => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const filename = request.document.originalFilename || t('review.document.untitled');
    const documentUrl = originalRequestDocumentUrl(request.reference);
    const isPDF =
        request.document.mimeType?.toLowerCase() === 'application/pdf' || filename.toLowerCase().endsWith('.pdf');
    const viewport = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(480);
    const [pages, setPages] = useState(0);
    const [page, setPage] = useState(1);
    const [zoom, setZoom] = useState(1);
    const [attempt, setAttempt] = useState(0);
    const onLoadSuccess = useCallback(({ numPages }: { numPages: number }) => {
        setPages(numPages);
        setPage(1);
    }, []);
    const onLoadError = useCallback(() => setPages(0), []);

    useEffect(() => {
        const element = viewport.current;
        if (!element) return;
        const resize = () => setWidth(Math.max(100, element.clientWidth - 32));
        resize();
        if (typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(resize);
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    const loading = (
        <div className="po-review-pdf-message" role="status">
            <Spinner size="sm" />
            {t('review.document.loading')}
        </div>
    );
    const error = (
        <div className="po-review-pdf-message" role="alert">
            <p>{t('review.document.loadError')}</p>
            <Button
                variant="secondary"
                size="sm"
                onPress={() => {
                    setPages(0);
                    setAttempt((value) => value + 1);
                }}
            >
                {t('review.document.retry')}
            </Button>
        </div>
    );

    return (
        <section
            className="po-review-document-panel"
            aria-label={t('review.document.title')}
            onKeyDown={(event) => {
                if (event.key === 'Escape' && onClose) {
                    event.preventDefault();
                    onClose();
                }
            }}
        >
            <header className="po-review-document-toolbar">
                {showFilename && (
                    <div className="po-review-pdf-file">
                        <FaFilePdf size={18} aria-hidden="true" />
                        <h2 title={filename}>{filename}</h2>
                    </div>
                )}
                <div className="po-review-pdf-controls">
                    <PDFControl
                        label={t('review.document.previousPage')}
                        disabled={page <= 1 || !pages}
                        onPress={() => setPage((value) => value - 1)}
                    >
                        <ChevronLeft size={16} aria-hidden="true" />
                    </PDFControl>
                    <span className="po-review-pdf-page-count" aria-live="polite">
                        {pages ? t('review.document.pageCount', { page, total: pages }) : 'PDF'}
                    </span>
                    <PDFControl
                        label={t('review.document.nextPage')}
                        disabled={!pages || page >= pages}
                        onPress={() => setPage((value) => value + 1)}
                    >
                        <ChevronRight size={16} aria-hidden="true" />
                    </PDFControl>
                    <PDFControl
                        label={t('review.document.zoomOut')}
                        disabled={!pages || zoom <= 0.5}
                        onPress={() => setZoom((value) => Math.max(0.5, value - 0.25))}
                    >
                        <ZoomOut size={16} aria-hidden="true" />
                    </PDFControl>
                    <PDFControl
                        iconOnly={false}
                        label={t('review.document.fitWidth')}
                        disabled={!pages}
                        onPress={() => setZoom(1)}
                    >
                        {Math.round(zoom * 100)}%
                    </PDFControl>
                    <PDFControl
                        label={t('review.document.zoomIn')}
                        disabled={!pages || zoom >= 2}
                        onPress={() => setZoom((value) => Math.min(2, value + 0.25))}
                    >
                        <ZoomIn size={16} aria-hidden="true" />
                    </PDFControl>
                    <Tooltip delay={250}>
                        <Tooltip.Trigger<'a'>
                            render={(props) => (
                                <a {...props} href={documentUrl} target="_blank" rel="noopener noreferrer" />
                            )}
                            className="po-review-pdf-open"
                            role="link"
                            aria-label={t('review.document.openNewTab')}
                        >
                            <ExternalLink size={16} aria-hidden="true" />
                        </Tooltip.Trigger>
                        <Tooltip.Content>{t('review.document.openNewTab')}</Tooltip.Content>
                    </Tooltip>
                    {onClose && (
                        <PDFControl label={t('orders.detail.closePreview')} onPress={onClose} autoFocus>
                            <X size={16} aria-hidden="true" />
                        </PDFControl>
                    )}
                </div>
            </header>
            <div
                ref={viewport}
                className="po-review-document-content po-review-pdf-viewport"
                aria-label={t('review.document.previewTitle', { filename })}
            >
                {isPDF ? (
                    <Document
                        key={attempt}
                        file={documentUrl}
                        options={pdfOptions}
                        suspense={false}
                        loading={loading}
                        error={error}
                        onLoadSuccess={onLoadSuccess}
                        onLoadError={onLoadError}
                        externalLinkTarget="_blank"
                        externalLinkRel="noopener noreferrer"
                    >
                        <Page
                            pageNumber={page}
                            width={Math.round(width * zoom)}
                            loading={loading}
                            error={error}
                            renderTextLayer
                            renderAnnotationLayer
                        />
                    </Document>
                ) : (
                    <div className="po-review-pdf-message" role="alert">
                        {t('review.document.unsupported')}
                    </div>
                )}
            </div>
        </section>
    );
}
