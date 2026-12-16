import { Button, Modal } from '@heroui/react';
import { useTranslation } from 'react-i18next';
import type { useBlocker } from 'react-router';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { DialogSubject } from './dialog-subject';

export function DiscardChangesDialog({
    blocker,
    isSaving,
    subject,
}: {
    blocker: ReturnType<typeof useBlocker>;
    isSaving: boolean;
    /** What would lose its edits, when it can be named. */
    subject?: { title: string; detail?: string };
}) {
    const { t } = useTranslation(commonNamespace);
    return (
        <Modal>
            <Modal.Backdrop
                isOpen={blocker.state === 'blocked'}
                onOpenChange={(open) => {
                    if (!open && blocker.state === 'blocked' && !isSaving) blocker.reset();
                }}
                isDismissable={!isSaving}
            >
                <Modal.Container size="sm" placement="center">
                    <Modal.Dialog aria-label={t('review.navigation.title')}>
                        <Modal.Header>
                            <Modal.Heading>{t('review.navigation.title')}</Modal.Heading>
                        </Modal.Header>
                        <Modal.Body>
                            {subject && <DialogSubject title={subject.title} detail={subject.detail} />}
                            <p className="po-review-navigation-description">{t('review.navigation.description')}</p>
                        </Modal.Body>
                        <Modal.Footer>
                            <Button
                                variant="secondary"
                                onPress={() => {
                                    if (blocker.state === 'blocked') blocker.reset();
                                }}
                                isDisabled={isSaving}
                            >
                                {t('review.navigation.stay')}
                            </Button>
                            <Button
                                variant="danger"
                                onPress={() => {
                                    if (blocker.state === 'blocked') blocker.proceed();
                                }}
                                isDisabled={isSaving}
                            >
                                {t('review.navigation.leave')}
                            </Button>
                        </Modal.Footer>
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </Modal>
    );
}
