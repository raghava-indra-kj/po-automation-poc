import { Button } from '@heroui/react';
import { Download, FileSpreadsheet, FileText, FileType2, Maximize2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { RequestDetails } from '@/infra/api/po-automation/contracts/requests';
import { originalRequestDocumentUrl } from '@/infra/api/po-automation/documents';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { SourceBadge } from '@/ui/components/source-badge';

/** The backend streams PDFs inline; Word/Excel are attachment downloads, not browser previews. */
export function RequestDocumentViewer({ request }: { request: RequestDetails }) {
    const { t } = useTranslation(commonNamespace);
    const mime = request.document.mimeType?.toLowerCase() ?? '';
    const filename = request.document.originalFilename || t('review.document.untitled');
    const isPDF = mime === 'application/pdf';
    const isExcel = filename.toLowerCase().endsWith('.xlsx');
    const looksLikePDF = filename.toLowerCase().endsWith('.pdf');
    const DocumentIcon = isExcel ? FileSpreadsheet : looksLikePDF || isPDF ? FileText : FileType2;
    const documentUrl = originalRequestDocumentUrl(request.id);

    return (
        <section className="po-review-document-panel" aria-label={t('review.document.title')}>
            <div className="po-review-pane-heading">
                <div className="po-review-pane-heading-info">
                    <span className="po-review-pane-symbol">
                        <DocumentIcon size={18} aria-hidden="true" />
                    </span>
                    <div className="po-review-pane-heading-copy">
                        <h2>{t('review.document.title')}</h2>
                        <p title={filename}>{filename}</p>
                    </div>
                </div>
                <SourceBadge source={request.document.source} />
            </div>
            <div className="po-review-document-toolbar">
                <span className="po-review-document-format">
                    {isPDF || looksLikePDF ? 'PDF' : isExcel ? 'XLSX' : 'DOCX'}
                </span>
                <div className="po-review-document-actions">
                    {isPDF && (
                        <a
                            href={documentUrl}
                            className="po-review-toolbar-link"
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={t('review.document.openNewTab')}
                        >
                            <Maximize2 size={15} aria-hidden="true" />
                            <span>{t('review.document.open')}</span>
                        </a>
                    )}
                </div>
            </div>
            <div className="po-review-document-content">
                {isPDF ? (
                    <iframe
                        title={t('review.document.previewTitle', { filename })}
                        src={documentUrl}
                        className="po-review-pdf-frame"
                        loading="lazy"
                        referrerPolicy="no-referrer"
                    />
                ) : (
                    <div className="po-review-file-fallback">
                        <span className="po-review-file-fallback-icon">
                            <DocumentIcon size={35} strokeWidth={1.5} aria-hidden="true" />
                        </span>
                        <h3>{t('review.document.previewUnavailable')}</h3>
                        <p>
                            {t('review.document.downloadDescription', {
                                format: isExcel ? 'Excel' : looksLikePDF ? 'PDF' : 'Word',
                            })}
                        </p>
                        <Button
                            variant="secondary"
                            size="md"
                            onPress={() => window.open(documentUrl, '_blank', 'noopener,noreferrer')}
                        >
                            <Download size={16} aria-hidden="true" />
                            {t('review.document.download')}
                        </Button>
                    </div>
                )}
            </div>
        </section>
    );
}
