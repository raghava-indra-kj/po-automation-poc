import { useEffect, useRef, useState } from 'react';
import { Button, Popover, Spinner } from '@heroui/react';
import { CircleAlert, FileSpreadsheet, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/infra/api/api-error';
import {
    allOrdersExcelFilename,
    exportAllOrdersExcel,
    exportOrderExcel,
    orderExcelFilename,
} from '@/infra/api/po-automation/orders';
import { commonNamespace } from '@/infra/i18n/namespaces';
import '../order-export.css';

type ExportProps = { orderId: number; poNumber: string } | { all: true; isDisabled: boolean };

export function OrderExportButton(props: ExportProps) {
    const { t } = useTranslation(commonNamespace);
    const all = 'all' in props;
    const button = useRef<HTMLButtonElement>(null);
    const container = useRef<HTMLDivElement>(null);
    const feedbackPanel = useRef<HTMLElement>(null);
    const pending = useRef<AbortController | null>(null);
    const [exporting, setExporting] = useState(false);
    const [errorOpen, setErrorOpen] = useState(false);
    const [tooLarge, setTooLarge] = useState(false);

    useEffect(() => () => pending.current?.abort(), []);

    useEffect(() => {
        if (!errorOpen) return;
        function escape(event: KeyboardEvent) {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            setErrorOpen(false);
            button.current?.focus();
        }
        function closeOutside(event: PointerEvent) {
            const target = event.target as Node;
            if (container.current?.contains(target) || feedbackPanel.current?.contains(target)) return;
            setErrorOpen(false);
        }
        document.addEventListener('keydown', escape, true);
        document.addEventListener('pointerdown', closeOutside);
        return () => {
            document.removeEventListener('keydown', escape, true);
            document.removeEventListener('pointerdown', closeOutside);
        };
    }, [errorOpen]);

    async function download() {
        if (pending.current || (all && props.isDisabled)) return;
        const controller = new AbortController();
        pending.current = controller;
        setErrorOpen(false);
        setExporting(true);
        try {
            const file = all
                ? await exportAllOrdersExcel(controller.signal)
                : await exportOrderExcel(props.orderId, controller.signal);
            if (controller.signal.aborted) return;
            const url = URL.createObjectURL(file);
            const link = document.createElement('a');
            try {
                link.href = url;
                link.download = all ? allOrdersExcelFilename() : orderExcelFilename(props.poNumber, props.orderId);
                document.body.append(link);
                link.click();
            } finally {
                link.remove();
                // Allow the browser to begin the download before releasing the blob.
                window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            }
        } catch (error) {
            if (!controller.signal.aborted) {
                setTooLarge(all && error instanceof ApiError && error.status === 413);
                setErrorOpen(true);
            }
        } finally {
            pending.current = null;
            if (!controller.signal.aborted) setExporting(false);
        }
    }

    const label = t(
        exporting ? 'orders.detail.exporting' : all ? 'orders.exportAll.label' : 'orders.detail.exportExcel',
    );
    return (
        <div className="po-order-export" ref={container} aria-busy={exporting}>
            <Button
                ref={button}
                size="sm"
                variant="secondary"
                className={all ? 'po-list-new-order' : undefined}
                aria-label={label}
                isPending={exporting}
                isDisabled={exporting || (all && props.isDisabled)}
                onPress={() => void download()}
            >
                {exporting ? <Spinner size="sm" /> : <FileSpreadsheet size={16} aria-hidden="true" />}
                <span className="po-order-export-label">{label}</span>
            </Button>
            <Popover.Content
                ref={feedbackPanel}
                triggerRef={button}
                isOpen={errorOpen}
                onOpenChange={setErrorOpen}
                isNonModal
                placement="bottom end"
                offset={8}
                className="popover po-order-export-feedback"
            >
                <Popover.Arrow />
                <div className="po-order-export-feedback-body">
                    <CircleAlert size={18} aria-hidden="true" />
                    <p role="alert">
                        {t(
                            tooLarge
                                ? 'orders.exportAll.tooLarge'
                                : all
                                  ? 'orders.exportAll.failed'
                                  : 'orders.detail.exportFailed',
                        )}
                    </p>
                    <button
                        type="button"
                        className="po-order-export-close"
                        aria-label={t('orders.detail.dismissExportError')}
                        onClick={() => {
                            setErrorOpen(false);
                            button.current?.focus();
                        }}
                    >
                        <X size={16} aria-hidden="true" />
                    </button>
                </div>
            </Popover.Content>
        </div>
    );
}
