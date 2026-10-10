import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Modal, Spinner } from '@heroui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
    ArrowLeft,
    Building2,
    CalendarClock,
    CheckCircle2,
    ClipboardList,
    FileText,
    MapPin,
    ReceiptText,
    Save,
    ShieldAlert,
    Truck,
    XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useBeforeUnload, useBlocker, useNavigate, useParams } from 'react-router';
import type { ExtractedPO } from '@/infra/api/po-automation/contracts/common';
import type commonMessages from '../../../../../public/locales/en/common.json';
import type { RequestDetails, ReviewPatch } from '@/infra/api/po-automation/contracts/requests';
import { acceptRequest, getRequest, rejectRequest, saveRequest } from '@/infra/api/po-automation/requests';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { EntityAvatar } from '@/ui/components/entity-avatar';
import { ErrorState } from '@/ui/components/error-state';
import { getSafeErrorMessage } from '@/ui/components/get-safe-error-message';
import { SectionCard } from '@/ui/components/section-card';
import { StatusChip } from '@/ui/components/status-chip';
import { poQueryKeys } from '@/ui/query/po-query-keys';
import { PageBreadcrumb } from '@/ui/layout/page-breadcrumb';
import { RequestDocumentViewer } from '../review/request-document-viewer';
import { AcceptRequestDialog, RejectRequestDialog } from '../review/request-decision-dialogs';
import { acceptanceIssues, rejectionReasonIssue } from '../review/review-decision';
import { RequestItemsEditor } from '../review/request-items-editor';
import { clonePO, isReviewDirty, poValueAtPath, validateReviewPatch } from '../review/review-draft';
import { ReviewField } from '../review/review-field';
import '../review/request-review.css';

type FieldKind = 'text' | 'date' | 'decimal' | 'multiline';
type FieldLabelKey = `review.fields.${keyof typeof commonMessages.review.fields}`;
type FieldDescription = {
    path: string;
    labelKey: FieldLabelKey;
    kind?: FieldKind;
    required?: boolean;
    maxLength?: number;
    wide?: boolean;
};
const poFields: FieldDescription[] = [
    { path: 'poNumber', labelKey: 'review.fields.poNumber', required: true, maxLength: 100 },
    { path: 'poDate', labelKey: 'review.fields.poDate', kind: 'date', required: true },
    { path: 'currency', labelKey: 'review.fields.currency', maxLength: 3 },
];
const buyerFields: FieldDescription[] = [
    { path: 'buyer.name', labelKey: 'review.fields.name', required: true, maxLength: 255 },
    { path: 'buyer.gstin', labelKey: 'review.fields.gstin', maxLength: 20 },
    { path: 'buyer.address', labelKey: 'review.fields.address', kind: 'multiline', maxLength: 10000, wide: true },
];
const supplierFields: FieldDescription[] = buyerFields.map((field) => ({
    ...field,
    path: field.path.replace('buyer', 'supplier'),
}));
const addressFields: FieldDescription[] = [
    { path: 'billTo.name', labelKey: 'review.fields.billToName', maxLength: 255 },
    { path: 'shipTo.name', labelKey: 'review.fields.shipToName', maxLength: 255 },
    { path: 'billTo.address', labelKey: 'review.fields.billToAddress', kind: 'multiline', maxLength: 10000 },
    { path: 'shipTo.address', labelKey: 'review.fields.shipToAddress', kind: 'multiline', maxLength: 10000 },
];
const totalFields: FieldDescription[] = [
    { path: 'totals.subtotal', labelKey: 'review.fields.subtotal', kind: 'decimal' },
    { path: 'totals.discountAmount', labelKey: 'review.fields.discountAmount', kind: 'decimal' },
    { path: 'totals.taxRate', labelKey: 'review.fields.taxRate', kind: 'decimal' },
    { path: 'totals.taxAmount', labelKey: 'review.fields.taxAmount', kind: 'decimal' },
    { path: 'totals.grandTotal', labelKey: 'review.fields.grandTotal', kind: 'decimal' },
];
const termsFields: FieldDescription[] = [
    { path: 'requestedDeliveryDate', labelKey: 'review.fields.requestedDeliveryDate', kind: 'date' },
    { path: 'paymentTerms', labelKey: 'review.fields.paymentTerms', kind: 'multiline', maxLength: 10000 },
    {
        path: 'deliveryInstructions',
        labelKey: 'review.fields.deliveryInstructions',
        kind: 'multiline',
        maxLength: 10000,
        wide: true,
    },
    { path: 'notes', labelKey: 'review.fields.notes', kind: 'multiline', maxLength: 10000, wide: true },
];

/** Updates a trusted fixed-schema field path without mutating the current query result. */
function updateField(po: ExtractedPO, path: string, value: string | null): ExtractedPO {
    const next = clonePO(po);
    const keys = path.split('.');
    let target = next as unknown as Record<string, unknown>;
    for (const key of keys.slice(0, -1)) target = target[key] as Record<string, unknown>;
    target[keys[keys.length - 1]] = value;
    return next;
}

type FieldsProps = {
    definitions: FieldDescription[];
    draft: ExtractedPO;
    isReadOnly: boolean;
    onChange: (path: string, value: string | null) => void;
    warningFor: (path: string) => string | undefined;
    errors: Record<string, string>;
};

function ReviewFields({ definitions, draft, isReadOnly, onChange, warningFor, errors }: FieldsProps) {
    const { t } = useTranslation(commonNamespace);
    return (
        <div className="po-review-field-grid">
            {definitions.map((field) => (
                <ReviewField
                    key={field.path}
                    path={field.path}
                    label={t(field.labelKey)}
                    kind={field.kind}
                    value={poValueAtPath(draft, field.path) as string | null}
                    onChange={(value) => onChange(field.path, value)}
                    isReadOnly={isReadOnly}
                    required={field.required}
                    maxLength={field.maxLength}
                    className={field.wide ? 'po-review-field-wide' : undefined}
                    warning={warningFor(field.path)}
                    error={errors[field.path]}
                />
            ))}
        </div>
    );
}

function DiscardChangesDialog({ blocker, isSaving }: { blocker: ReturnType<typeof useBlocker>; isSaving: boolean }) {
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

/** The review page compares, edits and decides on real Requests, using the backend for final validation. */
export default function RequestReviewPage() {
    const { t } = useTranslation(commonNamespace);
    const { requestId: rawRequestId } = useParams();
    const requestId = Number(rawRequestId);
    const validId = Number.isSafeInteger(requestId) && requestId > 0;
    const queryClient = useQueryClient();
    const navigate = useNavigate();
    const requestQuery = useQuery({
        queryKey: poQueryKeys.requests.detail(requestId),
        queryFn: () => getRequest(requestId),
        enabled: validId,
        refetchOnWindowFocus: false,
    });
    const [savedPO, setSavedPO] = useState<ExtractedPO | null>(null);
    const [draft, setDraft] = useState<ExtractedPO | null>(null);
    const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
    const [saveMessage, setSaveMessage] = useState<string | null>(null);
    const [acceptOpen, setAcceptOpen] = useState(false);
    const [rejectOpen, setRejectOpen] = useState(false);
    const [rejectionReason, setRejectionReason] = useState('');
    const [rejectionValidation, setRejectionValidation] = useState<string | null>(null);
    const [acceptPhase, setAcceptPhase] = useState<'saving' | 'accepting' | null>(null);
    const loadedRequestId = useRef<number | null>(null);
    const decisionInFlightRef = useRef(false);
    const allowDecisionNavigationRef = useRef(false);

    useEffect(() => {
        const data = requestQuery.data;
        if (!data || loadedRequestId.current === data.id) return;
        loadedRequestId.current = data.id;
        setSavedPO(clonePO(data.po));
        setDraft(clonePO(data.po));
        setValidationErrors({});
        setSaveMessage(null);
    }, [requestQuery.data]);

    const saving = useMutation({
        mutationFn: (patch: ReviewPatch) => saveRequest(requestId, patch),
        onSuccess: (updated: RequestDetails) => {
            const snapshot = clonePO(updated.po);
            setSavedPO(snapshot);
            setDraft(clonePO(snapshot));
            setValidationErrors({});
            setSaveMessage(t('review.save.success'));
            queryClient.setQueryData(poQueryKeys.requests.detail(updated.id), updated);
            void queryClient.invalidateQueries({ queryKey: poQueryKeys.requests.lists });
        },
        onError: () => setSaveMessage(null),
    });

    const accepting = useMutation({
        mutationFn: async () => {
            if (!savedPO || !draft) throw new Error('Missing Request draft.');
            // Save changes before accepting. A failed PATCH never proceeds to acceptance.
            if (isReviewDirty(savedPO, draft)) {
                setAcceptPhase('saving');
                const result = validateReviewPatch(savedPO, draft);
                if (!result.success) throw new Error('Invalid review corrections.');
                await saving.mutateAsync(result.patch);
            }
            setAcceptPhase('accepting');
            const result = await acceptRequest(requestId);
            if (!Number.isSafeInteger(result.purchaseOrderId) || result.purchaseOrderId <= 0) {
                throw new Error('The server returned an invalid Purchase Order ID.');
            }
            return result;
        },
        onSuccess: (result) => {
            queryClient.setQueryData<RequestDetails>(poQueryKeys.requests.detail(requestId), (current) =>
                current
                    ? {
                          ...current,
                          status: 'ACCEPTED',
                          purchaseOrderId: result.purchaseOrderId,
                          reviewedAt: result.acceptedAt,
                      }
                    : current,
            );
            void queryClient.invalidateQueries({ queryKey: poQueryKeys.requests.lists });
            void queryClient.invalidateQueries({ queryKey: poQueryKeys.orders.all });
            // Acceptance is committed; do not block navigation because of the old local draft snapshot.
            allowDecisionNavigationRef.current = true;
            navigate(`/purchase-orders/${result.purchaseOrderId}`, { replace: true });
        },
    });

    const rejecting = useMutation({
        mutationFn: (reason: string) => rejectRequest(requestId, reason),
        onSuccess: (result) => {
            queryClient.setQueryData<RequestDetails>(poQueryKeys.requests.detail(requestId), (current) =>
                current
                    ? {
                          ...current,
                          status: 'REJECTED',
                          rejectionReason: result.rejectionReason,
                          reviewedAt: result.reviewedAt,
                      }
                    : current,
            );
            // Rejection does NOT save the unsaved form. Discard local edits only after the server confirms rejection.
            if (savedPO) setDraft(clonePO(savedPO));
            setValidationErrors({});
            setSaveMessage(null);
            setRejectOpen(false);
            setRejectionReason('');
            setRejectionValidation(null);
            void queryClient.invalidateQueries({ queryKey: poQueryKeys.requests.lists });
        },
    });

    const isDirty = isReviewDirty(savedPO, draft);
    const editable = requestQuery.data?.status === 'PENDING_REVIEW';
    const deciding = accepting.isPending || rejecting.isPending;
    const isReadOnly = !editable || saving.isPending || deciding || acceptOpen || rejectOpen;
    const blocker = useBlocker(
        ({ currentLocation, nextLocation }) =>
            !allowDecisionNavigationRef.current && isDirty && currentLocation.pathname !== nextLocation.pathname,
    );

    useBeforeUnload(
        useCallback(
            (event: BeforeUnloadEvent) => {
                if (!isDirty || allowDecisionNavigationRef.current) return;
                event.preventDefault();
                event.returnValue = '';
            },
            [isDirty],
        ),
    );

    /** Check the exact required fields before opening the confirmation; backend validation remains authoritative. */
    function openAcceptance() {
        if (!editable || !savedPO || !draft || saving.isPending || deciding) return;
        const patchResult = validateReviewPatch(savedPO, draft);
        const errors: Record<string, string> = patchResult.success ? {} : { ...patchResult.errors };
        for (const issue of acceptanceIssues(draft)) {
            errors[issue.path] = t(`review.decision.validation.${issue.kind}`);
        }
        if (Object.keys(errors).length) {
            setValidationErrors(errors);
            setSaveMessage(null);
            return;
        }
        setValidationErrors({});
        accepting.reset();
        setAcceptPhase(null);
        setAcceptOpen(true);
    }

    function confirmAcceptance() {
        if (!editable || !acceptOpen || deciding || decisionInFlightRef.current) return;
        decisionInFlightRef.current = true;
        accepting.mutate(undefined, {
            onSettled: () => {
                decisionInFlightRef.current = false;
            },
        });
    }

    function openRejection() {
        if (!editable || saving.isPending || deciding) return;
        setRejectionReason('');
        setRejectionValidation(null);
        rejecting.reset();
        setRejectOpen(true);
    }

    function confirmRejection() {
        if (!editable || !rejectOpen || deciding || decisionInFlightRef.current) return;
        const error = rejectionReasonIssue(rejectionReason);
        if (error) {
            setRejectionValidation(
                t(`review.decision.validation.${error === 'required' ? 'reasonRequired' : 'tooLong'}`),
            );
            return;
        }
        setRejectionValidation(null);
        decisionInFlightRef.current = true;
        rejecting.mutate(rejectionReason.trim(), {
            onSettled: () => {
                decisionInFlightRef.current = false;
            },
        });
    }

    function change(path: string, value: string | null) {
        if (!editable || isReadOnly) return;
        setDraft((previous) => (previous ? updateField(previous, path, value) : previous));
        setSaveMessage(null);
        setValidationErrors((previous) => {
            const next = { ...previous };
            delete next[path];
            return next;
        });
    }
    function changeItems(items: ExtractedPO['items']) {
        if (!editable || isReadOnly) return;
        setDraft((previous) => (previous ? { ...previous, items } : previous));
        setSaveMessage(null);
        setValidationErrors({});
    }
    function save() {
        if (!savedPO || !draft || !editable || !isDirty || isReadOnly) return;
        const result = validateReviewPatch(savedPO, draft);
        if (!result.success) {
            setValidationErrors(result.errors);
            setSaveMessage(null);
            return;
        }
        setValidationErrors({});
        saving.mutate(result.patch);
    }
    function warningFor(path: string): string | undefined {
        const warning = requestQuery.data?.extractionWarnings.find((item) => item.field === path);
        if (!warning || !savedPO || !draft) return undefined;
        if (path.startsWith('items') && JSON.stringify(savedPO.items) !== JSON.stringify(draft.items)) return undefined;
        // Warnings relate to the saved extraction and must not imply an unsaved correction is still wrong.
        return JSON.stringify(poValueAtPath(savedPO, path)) === JSON.stringify(poValueAtPath(draft, path))
            ? warning.message
            : undefined;
    }

    const request = requestQuery.data;
    const visibleWarnings = request?.extractionWarnings.filter((warning) => Boolean(warningFor(warning.field))) ?? [];

    return (
        <div className="po-review-screen">
            <PageBreadcrumb />
            <div className="po-review-page-top">
                <div className="po-review-page-title">
                    <Link to="/requests" className="po-review-return">
                        <ArrowLeft size={16} aria-hidden="true" />
                        {t('navigation.backToRequests')}
                    </Link>
                    <h1>{t('pages.requestReview.title')}</h1>
                    {request && (
                        <p>
                            {request.po.poNumber ||
                                request.document.originalFilename ||
                                t('review.requestNumber', { number: request.id })}
                        </p>
                    )}
                </div>
                {request && (
                    <div className="po-review-page-meta">
                        <EntityAvatar name={request.po.buyer.name} size="sm" />
                        <div className="po-review-page-identity">
                            <strong>
                                {request.po.buyer.name ||
                                    request.document.originalFilename ||
                                    t('review.requestNumber', { number: request.id })}
                            </strong>
                            <small>{t('review.requestNumber', { number: request.id })}</small>
                        </div>
                        <StatusChip status={request.status} />
                        {request.status === 'ACCEPTED' && request.purchaseOrderId && (
                            <Link
                                className="po-review-confirmed-link"
                                to={`/purchase-orders/${request.purchaseOrderId}`}
                            >
                                {t('review.decision.accept.viewOrder')}
                            </Link>
                        )}
                    </div>
                )}
            </div>
            {!validId ? (
                <div className="po-review-center-message" role="alert">
                    {t('review.invalidRequest')}
                </div>
            ) : requestQuery.isPending ? (
                <div className="po-review-center-message" role="status">
                    <Spinner size="lg" />
                    {t('review.loading')}
                </div>
            ) : requestQuery.isError ? (
                <div className="po-review-center-message">
                    <ErrorState error={requestQuery.error} onRetry={() => void requestQuery.refetch()} />
                </div>
            ) : (
                request &&
                draft && (
                    <div className="po-review-workspace">
                        <RequestDocumentViewer request={request} />
                        <section className="po-review-editor-panel" aria-label={t('review.editor.title')}>
                            <div className="po-review-pane-heading po-review-editor-heading">
                                <div className="po-review-pane-heading-info">
                                    <span className="po-review-pane-symbol">
                                        <ClipboardList size={18} aria-hidden="true" />
                                    </span>
                                    <div className="po-review-pane-heading-copy">
                                        <h2>{t('review.editor.title')}</h2>
                                        <p>{t(editable ? 'review.editor.description' : 'review.editor.readOnly')}</p>
                                    </div>
                                </div>
                                {visibleWarnings.length > 0 && (
                                    <span className="po-review-warning-total">
                                        <ShieldAlert size={14} aria-hidden="true" />
                                        {t('review.warnings.count', { count: visibleWarnings.length })}
                                    </span>
                                )}
                            </div>
                            <div className="po-review-editor-scroll">
                                {request.rejectionReason && (
                                    <div className="po-review-status-note">
                                        <ShieldAlert size={17} aria-hidden="true" />
                                        <span>
                                            {t('review.rejectionReason')}: {request.rejectionReason}
                                        </span>
                                    </div>
                                )}
                                <SectionCard>
                                    <SectionCard.Header title={t('review.sections.po')} icon={FileText} tone="accent" />
                                    <SectionCard.Body>
                                        <ReviewFields
                                            definitions={poFields}
                                            draft={draft}
                                            isReadOnly={isReadOnly}
                                            onChange={change}
                                            warningFor={warningFor}
                                            errors={validationErrors}
                                        />
                                    </SectionCard.Body>
                                </SectionCard>
                                <SectionCard>
                                    <SectionCard.Header
                                        title={t('review.sections.buyer')}
                                        icon={Building2}
                                        tone="accent"
                                    />
                                    <SectionCard.Body>
                                        <ReviewFields
                                            definitions={buyerFields}
                                            draft={draft}
                                            isReadOnly={isReadOnly}
                                            onChange={change}
                                            warningFor={warningFor}
                                            errors={validationErrors}
                                        />
                                    </SectionCard.Body>
                                </SectionCard>
                                <SectionCard>
                                    <SectionCard.Header
                                        title={t('review.sections.supplier')}
                                        icon={Truck}
                                        tone="neutral"
                                    />
                                    <SectionCard.Body>
                                        <ReviewFields
                                            definitions={supplierFields}
                                            draft={draft}
                                            isReadOnly={isReadOnly}
                                            onChange={change}
                                            warningFor={warningFor}
                                            errors={validationErrors}
                                        />
                                    </SectionCard.Body>
                                </SectionCard>
                                <SectionCard>
                                    <SectionCard.Header
                                        title={t('review.sections.addresses')}
                                        icon={MapPin}
                                        tone="neutral"
                                    />
                                    <SectionCard.Body>
                                        <ReviewFields
                                            definitions={addressFields}
                                            draft={draft}
                                            isReadOnly={isReadOnly}
                                            onChange={change}
                                            warningFor={warningFor}
                                            errors={validationErrors}
                                        />
                                    </SectionCard.Body>
                                </SectionCard>
                                <SectionCard>
                                    <SectionCard.Header
                                        title={t('review.sections.items')}
                                        icon={ReceiptText}
                                        tone="accent"
                                    />
                                    <SectionCard.Body>
                                        <RequestItemsEditor
                                            items={draft.items}
                                            currency={draft.currency}
                                            isReadOnly={isReadOnly}
                                            onChange={changeItems}
                                            warningFor={warningFor}
                                            errors={validationErrors}
                                        />
                                    </SectionCard.Body>
                                </SectionCard>
                                <SectionCard>
                                    <SectionCard.Header
                                        title={t('review.sections.amounts')}
                                        icon={ReceiptText}
                                        tone="success"
                                    />
                                    <SectionCard.Body>
                                        <ReviewFields
                                            definitions={totalFields}
                                            draft={draft}
                                            isReadOnly={isReadOnly}
                                            onChange={change}
                                            warningFor={warningFor}
                                            errors={validationErrors}
                                        />
                                    </SectionCard.Body>
                                </SectionCard>
                                <SectionCard>
                                    <SectionCard.Header
                                        title={t('review.sections.terms')}
                                        icon={CalendarClock}
                                        tone="neutral"
                                    />
                                    <SectionCard.Body>
                                        <ReviewFields
                                            definitions={termsFields}
                                            draft={draft}
                                            isReadOnly={isReadOnly}
                                            onChange={change}
                                            warningFor={warningFor}
                                            errors={validationErrors}
                                        />
                                    </SectionCard.Body>
                                </SectionCard>
                            </div>
                            <div className="po-review-editor-footer">
                                <div className="po-review-save-feedback" role="status" aria-live="polite">
                                    {!editable ? (
                                        t('review.decision.readOnly')
                                    ) : saving.isError ? (
                                        getSafeErrorMessage(saving.error) || t('review.save.failed')
                                    ) : saveMessage ? (
                                        <span className="po-review-save-success">
                                            <CheckCircle2 size={15} aria-hidden="true" />
                                            {saveMessage}
                                        </span>
                                    ) : isDirty ? (
                                        t('review.save.unsaved')
                                    ) : (
                                        t('review.save.current')
                                    )}
                                    {Object.keys(validationErrors).length > 0 && (
                                        <span className="po-review-save-error" role="alert">
                                            {t('review.save.validationFailed')}
                                        </span>
                                    )}
                                </div>
                                {editable && (
                                    <div className="po-review-decision-actions">
                                        <Button
                                            variant="danger"
                                            isDisabled={saving.isPending || deciding}
                                            onPress={openRejection}
                                        >
                                            <XCircle size={16} aria-hidden="true" />
                                            {t('review.decision.reject.action')}
                                        </Button>
                                        <Button
                                            variant="secondary"
                                            isDisabled={!isDirty || saving.isPending || deciding}
                                            onPress={save}
                                        >
                                            {saving.isPending && !accepting.isPending ? (
                                                <Spinner size="sm" />
                                            ) : (
                                                <Save size={16} aria-hidden="true" />
                                            )}
                                            {saving.isPending && !accepting.isPending
                                                ? t('review.save.saving')
                                                : t('review.save.action')}
                                        </Button>
                                        <Button
                                            variant="primary"
                                            isDisabled={saving.isPending || deciding}
                                            onPress={openAcceptance}
                                        >
                                            <CheckCircle2 size={16} aria-hidden="true" />
                                            {t('review.decision.accept.action')}
                                        </Button>
                                    </div>
                                )}
                            </div>
                        </section>
                    </div>
                )
            )}
            <DiscardChangesDialog blocker={blocker} isSaving={saving.isPending || deciding} />
            <AcceptRequestDialog
                isOpen={acceptOpen}
                isPending={accepting.isPending}
                hasUnsavedChanges={isDirty}
                phase={acceptPhase}
                error={
                    accepting.isError
                        ? getSafeErrorMessage(accepting.error) ||
                          t(
                              acceptPhase === 'saving'
                                  ? 'review.decision.accept.saveFailed'
                                  : 'review.decision.accept.failed',
                          )
                        : null
                }
                onClose={() => {
                    if (!accepting.isPending) {
                        setAcceptOpen(false);
                        setAcceptPhase(null);
                        accepting.reset();
                    }
                }}
                onConfirm={confirmAcceptance}
            />
            <RejectRequestDialog
                isOpen={rejectOpen}
                isPending={rejecting.isPending}
                isDirty={isDirty}
                reason={rejectionReason}
                validationError={rejectionValidation}
                error={
                    rejecting.isError
                        ? getSafeErrorMessage(rejecting.error) || t('review.decision.reject.failed')
                        : null
                }
                onReasonChange={(reason) => {
                    setRejectionReason(reason);
                    setRejectionValidation(null);
                }}
                onClose={() => {
                    if (!rejecting.isPending) {
                        setRejectOpen(false);
                        rejecting.reset();
                    }
                }}
                onConfirm={confirmRejection}
            />
        </div>
    );
}
