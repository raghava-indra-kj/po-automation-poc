import { useState } from 'react';
import { Button, Input, Label, Modal, Spinner, TextField } from '@heroui/react';
import { AlertTriangle, CheckCircle2, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ResetScope } from '@/infra/api/po-automation/contracts/demo';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { canConfirmDemoReset, demoResetErrorKey, hasDemoResetCleanupWarning } from './demo-reset-presentation';
import { useDemoReset } from './demo-reset-queries';
import './demo-reset.css';

type DemoResetDialogProps = { isOpen: boolean; onOpenChange: (open: boolean) => void; onCompleted: () => void };

/** A single modal handles both scopes, explicit confirmation, errors, and the verified result. */
export function DemoResetDialog({ isOpen, onOpenChange, onCompleted }: DemoResetDialogProps) {
    const { t } = useTranslation(commonNamespace);
    const [scope, setScope] = useState<ResetScope>('gmail');
    const [confirmation, setConfirmation] = useState('');
    const reset = useDemoReset();
    const pending = reset.isPending;
    const completed = reset.data;
    const canSubmit = canConfirmDemoReset(scope, confirmation, pending);

    function dismiss() {
        if (pending) return;
        setScope('gmail');
        setConfirmation('');
        reset.reset();
        onOpenChange(false);
    }

    function changeOpen(open: boolean) {
        if (open) onOpenChange(true);
        else dismiss();
    }

    function changeScope(nextScope: ResetScope) {
        if (pending) return;
        setScope(nextScope);
        setConfirmation('');
        reset.reset();
    }

    async function confirmReset() {
        if (!canSubmit || completed) return;
        try {
            await reset.mutateAsync(scope);
            setConfirmation('');
            onCompleted();
        } catch {
            // Keep scope and typed confirmation so the operator can retry safely.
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
                <Modal.Container size="md" placement="center" scroll="inside" className="po-demo-modal-container">
                    <Modal.Dialog aria-label={t('demo.reset.title')} className="po-demo-modal-dialog">
                        <Modal.Header className="po-demo-modal-header">
                            <div className="po-demo-heading">
                                <span className="po-demo-heading-icon" aria-hidden="true">
                                    <RotateCcw size={19} />
                                </span>
                                <div>
                                    <Modal.Heading>{t('demo.reset.title')}</Modal.Heading>
                                    <p>{t('demo.reset.description')}</p>
                                </div>
                            </div>
                            {!pending && <Modal.CloseTrigger />}
                        </Modal.Header>
                        <Modal.Body className="po-demo-modal-body">
                            {completed ? (
                                <div className="po-demo-result" role="status">
                                    <div
                                        className={
                                            hasDemoResetCleanupWarning(completed)
                                                ? 'po-demo-result-heading is-warning'
                                                : 'po-demo-result-heading'
                                        }
                                    >
                                        {hasDemoResetCleanupWarning(completed) ? (
                                            <AlertTriangle size={19} aria-hidden="true" />
                                        ) : (
                                            <CheckCircle2 size={19} aria-hidden="true" />
                                        )}
                                        <strong>
                                            {t(
                                                hasDemoResetCleanupWarning(completed)
                                                    ? 'demo.reset.result.partial'
                                                    : 'demo.reset.result.completed',
                                            )}
                                        </strong>
                                    </div>
                                    <p>
                                        {t(
                                            completed.scope === 'gmail'
                                                ? 'demo.reset.result.gmailScope'
                                                : 'demo.reset.result.allScope',
                                        )}
                                    </p>
                                    <dl className="po-demo-result-counts">
                                        <div>
                                            <dt>{t('demo.reset.result.purchaseOrders')}</dt>
                                            <dd>{completed.deleted.purchaseOrders}</dd>
                                        </div>
                                        <div>
                                            <dt>{t('demo.reset.result.requests')}</dt>
                                            <dd>{completed.deleted.poRequests}</dd>
                                        </div>
                                        <div>
                                            <dt>{t('demo.reset.result.documents')}</dt>
                                            <dd>{completed.deleted.sourceDocuments}</dd>
                                        </div>
                                        <div>
                                            <dt>{t('demo.reset.result.gmailMessages')}</dt>
                                            <dd>{completed.deleted.gmailMessages}</dd>
                                        </div>
                                        <div>
                                            <dt>{t('demo.reset.result.syncRuns')}</dt>
                                            <dd>{completed.deleted.gmailSyncRuns}</dd>
                                        </div>
                                        <div>
                                            <dt>{t('demo.reset.result.processingJobs')}</dt>
                                            <dd>{completed.deleted.processingJobs}</dd>
                                        </div>
                                        <div>
                                            <dt>{t('demo.reset.result.attempts')}</dt>
                                            <dd>{completed.deleted.processingAttempts}</dd>
                                        </div>
                                        <div>
                                            <dt>{t('demo.reset.result.filesDeleted')}</dt>
                                            <dd>{completed.filesDeleted}</dd>
                                        </div>
                                    </dl>
                                    {hasDemoResetCleanupWarning(completed) && (
                                        <p className="po-demo-cleanup-warning" role="alert">
                                            {t('demo.reset.result.cleanupFailures', {
                                                count: completed.fileCleanupFailures,
                                            })}
                                        </p>
                                    )}
                                    <p className="po-demo-result-note">{t('demo.reset.result.gmailPreserved')}</p>
                                </div>
                            ) : (
                                <>
                                    <fieldset className="po-demo-scope-fieldset" disabled={pending}>
                                        <legend>{t('demo.reset.scopeLabel')}</legend>
                                        <label
                                            className={
                                                scope === 'gmail' ? 'po-demo-scope is-selected' : 'po-demo-scope'
                                            }
                                        >
                                            <input
                                                type="radio"
                                                name="po-demo-reset-scope"
                                                value="gmail"
                                                checked={scope === 'gmail'}
                                                onChange={() => changeScope('gmail')}
                                            />
                                            <span>
                                                <strong>{t('demo.reset.scopes.gmail.title')}</strong>
                                                <small>{t('demo.reset.scopes.gmail.description')}</small>
                                            </span>
                                        </label>
                                        <label
                                            className={scope === 'all' ? 'po-demo-scope is-selected' : 'po-demo-scope'}
                                        >
                                            <input
                                                type="radio"
                                                name="po-demo-reset-scope"
                                                value="all"
                                                checked={scope === 'all'}
                                                onChange={() => changeScope('all')}
                                            />
                                            <span>
                                                <strong>{t('demo.reset.scopes.all.title')}</strong>
                                                <small>{t('demo.reset.scopes.all.description')}</small>
                                            </span>
                                        </label>
                                    </fieldset>
                                    <div className="po-demo-warning">
                                        <AlertTriangle size={18} aria-hidden="true" />
                                        <p>{t('demo.reset.irreversible')}</p>
                                    </div>
                                    <TextField className="po-demo-confirm-field" isReadOnly={pending}>
                                        <Label htmlFor="po-demo-confirmation">{t('demo.reset.confirmLabel')}</Label>
                                        <Input
                                            id="po-demo-confirmation"
                                            value={confirmation}
                                            placeholder={t('demo.reset.confirmPlaceholder')}
                                            autoComplete="off"
                                            onChange={(event) => setConfirmation(event.target.value)}
                                            readOnly={pending}
                                        />
                                    </TextField>
                                    {reset.isError && (
                                        <div className="po-demo-error" role="alert">
                                            <AlertTriangle size={17} aria-hidden="true" />
                                            <p>{t(demoResetErrorKey(reset.error))}</p>
                                        </div>
                                    )}
                                    <p className="po-demo-local-note">{t('demo.reset.localNote')}</p>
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
                                        isDisabled={!canSubmit}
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
