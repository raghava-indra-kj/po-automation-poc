import { useEffect, useState } from 'react';
import { Button, Spinner } from '@heroui/react';
import { Download, X } from 'lucide-react';
import { FaFileExcel, FaFileWord } from 'react-icons/fa6';
import { useTranslation } from 'react-i18next';
import type { RequestDetails } from '@/infra/api/po-automation/contracts/requests';
import { originalRequestDocumentUrl } from '@/infra/api/po-automation/documents';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { readExcelPreview, readWordPreview, type PreviewSheet } from './office-document-parser';
import './office-document-viewer.css';

export default function OfficeDocumentViewer({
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
    const url = originalRequestDocumentUrl(request.reference);
    const isWord = filename.toLowerCase().endsWith('.docx') || request.document.mimeType?.includes('wordprocessingml');
    const [preview, setPreview] = useState<{ html?: string; sheets?: PreviewSheet[] } | null>(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [selected, setSelected] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        void (async () => {
            const response = await fetch(url, { signal: controller.signal });
            if (!response.ok || Number(response.headers.get('Content-Length')) > 20 * 1024 * 1024)
                throw new Error('Document unavailable');
            const bytes = await response.arrayBuffer();
            if (bytes.byteLength > 20 * 1024 * 1024) throw new Error('Document exceeds preview limit');
            const result = isWord ? { html: await readWordPreview(bytes) } : { sheets: await readExcelPreview(bytes) };
            if (!controller.signal.aborted) setPreview(result);
        })().catch(() => {
            if (!controller.signal.aborted) setFailed(true);
        });
        return () => controller.abort();
    }, [url, isWord, attempt]);
    const sheet = preview?.sheets?.[selected];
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
                        {isWord ? (
                            <FaFileWord size={18} aria-hidden="true" />
                        ) : (
                            <FaFileExcel size={18} aria-hidden="true" />
                        )}
                        <h2 title={filename}>{filename}</h2>
                    </div>
                )}
                <div className="po-review-pdf-controls">
                    <a
                        href={url}
                        download
                        className="po-review-pdf-open"
                        aria-label={t('review.document.downloadOriginal')}
                    >
                        <Download size={16} aria-hidden="true" />
                    </a>
                    {onClose && (
                        <Button
                            isIconOnly
                            size="sm"
                            variant="ghost"
                            autoFocus
                            aria-label={t('orders.detail.closePreview')}
                            onPress={onClose}
                        >
                            <X size={16} aria-hidden="true" />
                        </Button>
                    )}
                </div>
            </header>
            <div className="po-office-preview" aria-label={t('review.document.previewTitle', { filename })}>
                {!preview && !failed && (
                    <div className="po-review-pdf-message" role="status">
                        <Spinner size="sm" />
                        {t('review.document.loadingOffice')}
                    </div>
                )}
                {failed && (
                    <div className="po-review-pdf-message" role="alert">
                        <p>{t('review.document.officeLoadError')}</p>
                        <Button
                            size="sm"
                            variant="secondary"
                            onPress={() => {
                                setPreview(null);
                                setFailed(false);
                                setSelected(0);
                                setAttempt((value) => value + 1);
                            }}
                        >
                            {t('review.document.retry')}
                        </Button>
                    </div>
                )}
                {preview?.html && (
                    <iframe title={filename} sandbox="" srcDoc={preview.html} className="po-word-preview" />
                )}
                {preview?.sheets && (
                    <>
                        <nav className="po-office-sheets" aria-label={t('review.document.worksheet')}>
                            {preview.sheets.map((value, index) => (
                                <Button
                                    key={value.name}
                                    size="sm"
                                    variant={selected === index ? 'secondary' : 'ghost'}
                                    aria-pressed={selected === index}
                                    onPress={() => setSelected(index)}
                                >
                                    {value.name}
                                </Button>
                            ))}
                        </nav>
                        <div className="po-excel-scroll">
                            {sheet && (
                                <table
                                    className="po-excel-preview"
                                    aria-label={sheet.name}
                                    style={{ width: sheet.widths.reduce((sum, width) => sum + width, 0) }}
                                >
                                    <colgroup>
                                        {sheet.widths.map((width, index) => (
                                            <col key={index} style={{ width }} />
                                        ))}
                                    </colgroup>
                                    <tbody>
                                        {sheet.rows.map((row, index) => (
                                            <tr key={index} style={{ height: row.height }}>
                                                {row.cells.map((cell, column) => (
                                                    <td
                                                        key={column}
                                                        colSpan={cell.colSpan}
                                                        rowSpan={cell.rowSpan}
                                                        style={cell.style}
                                                    >
                                                        {cell.text}
                                                    </td>
                                                ))}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    </>
                )}
            </div>
            {preview && <p className="po-office-preview-note">{t('review.document.officePreviewNote')}</p>}
        </section>
    );
}
