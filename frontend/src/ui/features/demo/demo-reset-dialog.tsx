import { DialogWarning } from '@/ui/components/dialog-subject';
import { useRef } from 'react';
import { Button, Modal, Spinner } from '@heroui/react';
import { AlertTriangle, CheckCircle2, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { demoResetErrorKey, hasDemoResetCleanupWarning } from './demo-reset-presentation';
import { useDemoReset } from './demo-reset-queries';
import './demo-reset.css';

type DemoResetDialogProps = { isOpen: boolean; onOpenChange: (open: boolean) => void; onCompleted: () => void };

/** The Reset button confirms a full demo reset; the backend owns deletion and cleanup. */
export function DemoResetDialog({ isOpen, onOpenChange, onCompleted }: DemoResetDialogProps) {
    const { t } = useTranslation(commonNamespace);
    const submitting = useRef(false);
    const reset = useDemoReset();
    const pending = reset.isPending;
    const completed = reset.data;
    const cleanupWarning = completed ? hasDemoResetCleanupWarning(completed) : false;

    function dismiss() {
        if (pending) return;
        reset.reset();
        onOpenChange(false);
    }

    function changeOpen(open: boolean) {
        if (open) onOpenChange(true);
        else dismiss();
    }

    async function confirmReset() {
        if (pending || completed || submitting.current) return;
        submitting.current = true;
        try {
            await reset.mutateAsync();
            onCompleted();
        } catch {
            // Keep the dialog open so the operator can retry.
        } finally {
            submitting.current = false;
        }
    }

    return (
        <Modal>
            <Modal.Backdrop
                isOpen={isOpen}
                onOpenChange={changeOpen}
                isDismissable={!pending}
                isKeyboardDismissDisabled={pending}
            >
                <Modal.Container size="sm" placement="center" scroll="inside" className="po-demo-modal-container">
                    <Modal.Dialog aria-label={t('demo.reset.title')} className="po-demo-modal-dialog">
                        <Modal.Header className="po-demo-modal-header">
                            <Modal.Heading>{t('demo.reset.title')}</Modal.Heading>
                            {!pending && <Modal.CloseTrigger />}
                        </Modal.Header>
                        <Modal.Body className="po-demo-modal-body">
                            {completed ? (
                                <div className="po-demo-result" role="status">
                                    <div
                                        className={
                                            cleanupWarning
                                                ? 'po-demo-result-heading is-warning'
                                                : 'po-demo-result-heading'
                                        }
                                    >
                                        {cleanupWarning ? (
                                            <AlertTriangle size={19} aria-hidden="true" />
                                        ) : (
                                            <CheckCircle2 size={19} aria-hidden="true" />
                                        )}
                                        <strong>
                                            {t(
                                                cleanupWarning
                                                    ? 'demo.reset.result.partial'
                                                    : 'demo.reset.result.completed',
                                            )}
                                        </strong>
                                    </div>
                                    {cleanupWarning && (
                                        <p role="alert">
                                            {t('demo.reset.result.cleanupFailures', {
                                                count: completed.fileCleanupFailures,
                                            })}
                                        </p>
                                    )}
                                </div>
                            ) : (
                                <>
                                    <div className="po-demo-confirmation">
                                        <p className="po-demo-confirmation-lead">{t('demo.reset.confirmation')}</p>
                                        <DialogWarning>{t('demo.reset.description')}</DialogWarning>
                                    </div>
                                    {reset.isError && (
                                        <div className="po-demo-error" role="alert">
                                            <AlertTriangle size={17} aria-hidden="true" />
                                            <p>{t(demoResetErrorKey(reset.error))}</p>
                                        </div>
                                    )}
                                </>
                            )}
                        </Modal.Body>
                        <Modal.Footer className="po-demo-modal-footer">
                            {completed ? (
                                <Button variant="primary" onPress={dismiss}>
                                    {t('demo.reset.done')}
                                </Button>
                            ) : (
                                <>
                                    <Button variant="secondary" onPress={dismiss} isDisabled={pending}>
                                        {t('demo.reset.cancel')}
                                    </Button>
                                    <Button
                                        variant="danger"
                                        onPress={() => void confirmReset()}
                                        isDisabled={pending}
                                        isPending={pending}
                                    >
                                        {pending ? <Spinner size="sm" /> : <RotateCcw size={16} aria-hidden="true" />}
                                        {t(pending ? 'demo.reset.resetting' : 'demo.reset.confirmAction')}
                                    </Button>
                                </>
                            )}
                        </Modal.Footer>
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </Modal>
    );
}
