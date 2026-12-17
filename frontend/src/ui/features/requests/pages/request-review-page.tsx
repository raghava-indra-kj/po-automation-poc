import { lazy, Suspense, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button, Chip, Spinner, Toast } from '@heroui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
    ArrowLeft,
    Building2,
    CalendarClock,
    CheckCircle2,
    AlertTriangle,
    CircleAlert,
    ChevronDown,
    ChevronRight,
    ClipboardList,
    FileText,
    Link2,
    MapPin,
    ReceiptText,
    Save,
    Sparkles,
    XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useBeforeUnload, useBlocker, useNavigate, useParams } from 'react-router';
import { ApiError } from '@/infra/api/api-error';
import type { ExtractedPO } from '@/infra/api/po-automation/contracts/common';
import { requestReferenceSchema } from '@/infra/api/po-automation/contracts/common';
import type commonMessages from '../../../../../public/locales/en/common.json';
import type { DuplicateOrder, RequestDetails, ReviewPatch } from '@/infra/api/po-automation/contracts/requests';
import type { ProductMatchApply, UnitConversion } from '@/infra/api/po-automation/contracts/resolutions';
import { DuplicatePurchaseOrderError } from '@/infra/api/po-automation/duplicate-purchase-order';
import {
    acceptRequest,
    applyProductMatches,
    createLineProduct,
    getRequest,
    rejectRequest,
    resolveCustomer,
    resolveLine,
    saveRequest,
    suggestRequestProducts,
} from '@/infra/api/po-automation/requests';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { CustomerAvatar } from '@/ui/components/customer-avatar';
import { DiscardChangesDialog } from '@/ui/components/discard-changes-dialog';
import { ErrorState } from '@/ui/components/error-state';
import { getSafeErrorMessage } from '@/ui/components/get-safe-error-message';
import { ReviewSection } from '../review/review-section';
import { calculateTotals } from '../review/amounts';
import { TotalsSummary } from '../review/totals-summary';
import { ResizableReviewWorkspace } from '../review/resizable-review-workspace';
import { StatusChip } from '@/ui/components/status-chip';
import { poQueryKeys } from '@/ui/query/po-query-keys';
import { DuplicateOrderDialog, RejectRequestDialog } from '../review/request-decision-dialogs';
import { acceptanceIssues, rejectionReasonIssue } from '../review/review-decision';
import { itemFieldConfig, RequestItemsEditor } from '../review/request-items-editor';
import { activeReviewWarnings, type WarningTarget } from '../review/review-warnings';
import { clonePO, isReviewDirty, poValueAtPath, validateReviewPatch } from '../review/review-draft';
import { ReviewField } from '../review/review-field';
import { RequestDuplicateBanner } from '../review/request-duplicate-banner';
import { LineChecksSummary } from '../review/line-check-flags';
import { summarizeLineChecks } from '../review/line-check-issues';
import { type ConvertTo, ResolveLineDialog, type ResolveTarget } from '../review/resolve-line-dialog';
import { ProductMatchesDialog } from '../review/product-matches-dialog';
import { ProductFormDialog } from '../../products/components/product-form-dialog';
import { CustomerPanel, ResolveCustomerDialog, type CustomerResolveTarget } from '../review/customer-panel';
import { ContactDetailsSection } from '@/ui/features/contact/contact-details-section';
import '../review/request-review.css';

const RequestDocumentViewer = lazy(() =>
    import('../review/request-document-viewer').then((module) => ({ default: module.RequestDocumentViewer })),
);

type FieldKind = 'text' | 'date' | 'decimal' | 'money' | 'multiline';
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
];
const buyerFields: FieldDescription[] = [
    { path: 'buyer.name', labelKey: 'review.fields.customerName', required: true, maxLength: 255 },
    { path: 'buyer.gstin', labelKey: 'review.fields.gstin', maxLength: 20 },
    { path: 'buyer.address', labelKey: 'review.fields.customerAddress', kind: 'multiline', maxLength: 500, wide: true },
];
const supplierFields: FieldDescription[] = buyerFields.map((field) => ({
    ...field,
    path: field.path.replace('buyer', 'supplier'),
    labelKey:
        field.path === 'buyer.name'
            ? 'review.fields.supplierName'
            : field.path === 'buyer.address'
              ? 'review.fields.supplierAddress'
              : field.labelKey,
}));
const addressFields: FieldDescription[] = [
    { path: 'billTo.name', labelKey: 'review.fields.billToName', maxLength: 255 },
    { path: 'shipTo.name', labelKey: 'review.fields.shipToName', maxLength: 255 },
    { path: 'billTo.address', labelKey: 'review.fields.billToAddress', kind: 'multiline', maxLength: 500 },
    { path: 'shipTo.address', labelKey: 'review.fields.shipToAddress', kind: 'multiline', maxLength: 500 },
];
const totalFields: FieldDescription[] = [
    { path: 'totals.subtotal', labelKey: 'review.fields.subtotal', kind: 'money' },
    { path: 'totals.taxAmount', labelKey: 'review.fields.taxAmount', kind: 'money' },
    { path: 'totals.grandTotal', labelKey: 'review.fields.grandTotal', kind: 'money' },
];
const termsFields: FieldDescription[] = [
    { path: 'requestedDeliveryDate', labelKey: 'review.fields.requestedDeliveryDate', kind: 'date' },
    {
        path: 'deliveryInstructions',
        labelKey: 'review.fields.deliveryInstructions',
        kind: 'multiline',
        maxLength: 10000,
    },
    { path: 'paymentTerms', labelKey: 'review.fields.paymentTerms', kind: 'multiline', maxLength: 10000 },
    { path: 'notes', labelKey: 'review.fields.notes', kind: 'multiline', maxLength: 10000 },
];

const reviewSectionPaths = {
    contact: [],
    customer: [],
    po: ['poNumber', 'poDate'],
    parties: ['buyer', 'supplier'],
    addresses: ['billTo', 'shipTo'],
    items: ['items', 'totals'],
    terms: ['requestedDeliveryDate', 'deliveryInstructions', 'paymentTerms', 'notes'],
} as const;
type ReviewSectionId = keyof typeof reviewSectionPaths;
const reviewSectionIds = Object.keys(reviewSectionPaths) as ReviewSectionId[];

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
    displayValue: boolean;
    onChange: (path: string, value: string | null) => void;
    errors: Record<string, string>;
    groupLabel?: string;
    totals?: boolean;
    /** `terms` lays the delivery and terms fields out by the space available. */
    layout?: 'terms';
};

function ReviewFields({
    definitions,
    draft,
    isReadOnly,
    displayValue,
    onChange,
    errors,
    groupLabel,
    totals,
    layout,
}: FieldsProps) {
    const { t } = useTranslation(commonNamespace);
    return (
        <div className="po-review-fields-container" role={groupLabel ? 'group' : undefined} aria-label={groupLabel}>
            {groupLabel && <h4>{groupLabel}</h4>}
            <div
                className={`po-review-field-grid${groupLabel ? ' po-review-group-field-grid' : ''}${totals ? ' po-review-totals-grid' : ''}${layout === 'terms' ? ' po-review-terms-grid' : ''}`}
            >
                {definitions.map((field) => (
                    <ReviewField
                        key={field.path}
                        path={field.path}
                        label={t(field.labelKey)}
                        kind={field.kind}
                        value={poValueAtPath(draft, field.path) as string | null}
                        onChange={(value) => onChange(field.path, value)}
                        isReadOnly={isReadOnly}
                        displayValue={displayValue}
                        required={field.required}
                        maxLength={field.maxLength}
                        className={[
                            field.wide && 'po-review-field-wide',
                            totals && field.path === 'totals.grandTotal' && 'po-review-grand-total',
                        ]
                            .filter(Boolean)
                            .join(' ')}
                        error={errors[field.path]}
                    />
                ))}
            </div>
        </div>
    );
}

/** The review page compares, edits and decides on real Requests, using the backend for final validation. */
export default function RequestReviewPage() {
    const { t } = useTranslation(commonNamespace);
    const { requestId: rawRequestId } = useParams();
    const requestId = rawRequestId ?? '';
    const validId =
        requestReferenceSchema.safeParse(requestId).success ||
        (/^[1-9][0-9]*$/.test(requestId) && Number.isSafeInteger(Number(requestId)));
    const queryClient = useQueryClient();
    const navigate = useNavigate();
    const requestQuery = useQuery({
        queryKey: poQueryKeys.requests.detail(requestId),
        queryFn: () => getRequest(requestId),
        enabled: validId,
        refetchInterval: (query) => (query.state.data?.status === 'PROCESSING' ? 5_000 : false),
        refetchIntervalInBackground: false,
        refetchOnWindowFocus: (query) =>
            query.state.data?.status === 'PROCESSING' ||
            (query.state.data?.status === 'PENDING_REVIEW' &&
                query.state.data.lineChecks.some((check) => check.issues.includes('UNIT_MISMATCH'))),
    });
    const [savedPO, setSavedPO] = useState<ExtractedPO | null>(null);
    const [draft, setDraft] = useState<ExtractedPO | null>(null);
    const [draftRequestId, setDraftRequestId] = useState<number | null>(null);
    const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
    const [warningsExpanded, setWarningsExpanded] = useState(false);
    const [warningTarget, setWarningTarget] = useState<WarningTarget | null>(null);
    const warningsSummaryId = useId();
    const rejectionReasonId = useId();
    const warningsSummaryRef = useRef<HTMLDivElement>(null);
    const [sectionDisclosure, setSectionDisclosure] = useState({
        collapsed: new Set<ReviewSectionId>(),
        validationCycle: validationErrors,
    });
    // A fresh validation attempt opens invalid sections before their fields receive focus.
    if (sectionDisclosure.validationCycle !== validationErrors) {
        setSectionDisclosure({
            collapsed: new Set([...sectionDisclosure.collapsed].filter((id) => !sectionErrors(reviewSectionPaths[id]))),
            validationCycle: validationErrors,
        });
    }
    const allSectionsExpanded = sectionDisclosure.collapsed.size === 0;
    const [saveToasts] = useState(() => new Toast.Queue({ maxVisibleToasts: 1 }));
    useEffect(() => () => saveToasts.clear(), [saveToasts]);
    const [rejectOpen, setRejectOpen] = useState(false);
    const [duplicateOrder, setDuplicateOrder] = useState<DuplicateOrder | null>(null);
    const [resolveTarget, setResolveTarget] = useState<ResolveTarget | null>(null);
    const [createProductTarget, setCreateProductTarget] = useState<{
        lineNumber: number;
        issue: 'MISSING_CODE' | 'NOT_SUPPLIED';
        productCode: string | null;
        description: string | null;
        uom: string | null;
        unitPrice: string | null;
    } | null>(null);
    const [productMatchesOpen, setProductMatchesOpen] = useState(false);
    const [customerTarget, setCustomerTarget] = useState<CustomerResolveTarget | null>(null);
    const [rejectionReason, setRejectionReason] = useState('');
    const [rejectionValidation, setRejectionValidation] = useState<string | null>(null);
    const [acceptPhase, setAcceptPhase] = useState<'saving' | 'accepting' | null>(null);
    const loadedRequest = useRef<{ data: RequestDetails; reviewLoaded: boolean } | null>(null);
    const decisionInFlightRef = useRef(false);
    const allowDecisionNavigationRef = useRef(false);
    const editorScrollRef = useRef<HTMLDivElement>(null);
    function focusField(path: string) {
        const fields = editorScrollRef.current?.querySelectorAll<HTMLElement>('[data-review-path]');
        const field = fields && Array.from(fields).find((element) => element.dataset.reviewPath === path);
        const control =
            field?.querySelector<HTMLElement>(
                '[role="spinbutton"], input:not([type="hidden"]), textarea, button:not(.po-review-field-help)',
            ) ?? field;
        control?.focus({ preventScroll: true });
        control?.scrollIntoView?.({ block: 'nearest' });
    }
    useEffect(() => {
        if (!warningTarget) return;
        const frame = requestAnimationFrame(() => focusField(warningTarget.path));
        return () => cancelAnimationFrame(frame);
    }, [warningTarget]);

    useEffect(() => {
        const data = requestQuery.data;
        if (!data) return;
        const previous = loadedRequest.current;
        if (previous?.data === data) return;
        loadedRequest.current = { data, reviewLoaded: data.status !== 'PROCESSING' && data.status !== 'FAILED' };
        // A refreshed conversion can carry newer saved values. Adopt them only while the editor is pristine.
        if (previous?.data.id === data.id && previous.reviewLoaded) {
            if (savedPO && draft && !isReviewDirty(savedPO, draft) && isReviewDirty(savedPO, data.po)) {
                setSavedPO(clonePO(data.po));
                setDraft(clonePO(data.po));
            }
            return;
        }
        setSavedPO(clonePO(data.po));
        setDraft(clonePO(data.po));
        setDraftRequestId(data.id);
        setValidationErrors({});
        setWarningsExpanded(false);
        setWarningTarget(null);
        setDuplicateOrder(null);
    }, [requestQuery.data, savedPO, draft]);

    useEffect(() => {
        const data = requestQuery.data;
        if (data && requestId !== data.reference) {
            queryClient.setQueryData(poQueryKeys.requests.detail(data.reference), data);
            navigate(`/requests/${data.reference}`, { replace: true });
        }
    }, [requestQuery.data, requestId, queryClient, navigate]);

    const saving = useMutation({
        mutationFn: (patch: ReviewPatch) => saveRequest(requestId, patch),
        onSuccess: (updated: RequestDetails) => {
            const snapshot = clonePO(updated.po);
            setSavedPO(snapshot);
            setDraft(clonePO(snapshot));
            setValidationErrors({});
            saveToasts.add({ title: t('review.save.success'), variant: 'success' }, { timeout: 4000 });
            queryClient.setQueryData(poQueryKeys.requests.detail(requestId), updated);
            void queryClient.invalidateQueries({ queryKey: poQueryKeys.requests.lists });
        },
    });

    // A resolution changes the saved lines on the server, so the draft restarts from the returned request.
    const resolving = useMutation({
        mutationFn: ({
            target,
            note,
            productId,
            conversion,
            priceBasisConfirmed,
            convertTo,
        }: {
            target: ResolveTarget;
            note?: string | null;
            productId: number | null;
            conversion?: UnitConversion;
            priceBasisConfirmed?: true;
            convertTo?: ConvertTo;
        }) =>
            resolveLine(requestId, target.lineNumber, {
                issue: target.issue,
                action: target.action,
                ...(note ? { note } : {}),
                ...(productId !== null ? { productId } : {}),
                ...(conversion ? { conversion } : {}),
                ...(priceBasisConfirmed ? { priceBasisConfirmed } : {}),
                ...(convertTo ? { targetUnit: convertTo.unit, targetQuantity: convertTo.quantity } : {}),
            }),
        onSuccess: (updated: RequestDetails) => applyResolution(updated),
        onError: (_error, { target }) => {
            if (target.action === 'CONFIRM_CONVERSION') void requestQuery.refetch();
        },
    });

    const resolvingCustomer = useMutation({
        mutationFn: ({
            target,
            choice,
        }: {
            target: CustomerResolveTarget;
            choice: { customerId?: number; addressId?: number };
        }) => resolveCustomer(requestId, { issue: target.issue, action: target.action, ...choice }),
        onSuccess: (updated: RequestDetails) => applyResolution(updated),
    });

    const productSuggestions = useMutation({
        mutationFn: () => suggestRequestProducts(requestId),
        onSuccess: () => setProductMatchesOpen(true),
    });
    const productMatches = useMutation({
        mutationFn: (body: ProductMatchApply) => applyProductMatches(requestId, body),
        onSuccess: (updated: RequestDetails) => {
            setProductMatchesOpen(false);
            applyResolution(updated);
        },
    });

    function applyResolution(updated: RequestDetails) {
        const snapshot = clonePO(updated.po);
        setSavedPO(snapshot);
        setDraft(clonePO(snapshot));
        setValidationErrors({});
        setResolveTarget(null);
        setCustomerTarget(null);
        saveToasts.add({ title: t('review.resolutions.applied'), variant: 'success' }, { timeout: 4000 });
        queryClient.setQueryData(poQueryKeys.requests.detail(requestId), updated);
        void queryClient.invalidateQueries({ queryKey: poQueryKeys.requests.lists });
    }

    const accepting = useMutation({
        mutationFn: async (allowDuplicate: boolean) => {
            if (!savedPO || !draft) throw new Error('Missing Request draft.');
            // Save changes before accepting. A failed PATCH never proceeds to acceptance.
            if (isReviewDirty(savedPO, draft)) {
                setAcceptPhase('saving');
                const result = validateReviewPatch(savedPO, draft);
                if (!result.success) throw new Error('Invalid review corrections.');
                await saving.mutateAsync(result.patch);
            }
            setAcceptPhase('accepting');
            const result = allowDuplicate
                ? await acceptRequest(requestId, { allowDuplicate: true })
                : await acceptRequest(requestId);
            if (!Number.isSafeInteger(result.purchaseOrderId) || result.purchaseOrderId <= 0) {
                throw new Error('The server returned an invalid Purchase Order ID.');
            }
            return result;
        },
        onError: (error) => {
            if (error instanceof DuplicatePurchaseOrderError) setDuplicateOrder(error.order);
            // Accept re-checks the lines against the current product master; reload to show what it found.
            if (error instanceof ApiError && error.code === 'requests.unresolved_issues') {
                void queryClient.invalidateQueries({ queryKey: poQueryKeys.requests.detail(requestId) });
            }
        },
        onSuccess: (result) => {
            setDuplicateOrder(null);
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
            setRejectOpen(false);
            setRejectionReason('');
            setRejectionValidation(null);
            void queryClient.invalidateQueries({ queryKey: poQueryKeys.requests.lists });
        },
    });

    const isDirty = isReviewDirty(savedPO, draft);
    const editable = requestQuery.data?.status === 'PENDING_REVIEW';
    const deciding = accepting.isPending || rejecting.isPending;
    const isReadOnly =
        !editable ||
        saving.isPending ||
        deciding ||
        rejectOpen ||
        duplicateOrder !== null ||
        resolving.isPending ||
        resolveTarget !== null ||
        createProductTarget !== null ||
        resolvingCustomer.isPending ||
        productSuggestions.isPending ||
        productMatches.isPending ||
        productMatchesOpen ||
        customerTarget !== null;
    // Customer and address flags block acceptance just like blocking line issues.
    const openBlockingIssues =
        summarizeLineChecks(requestQuery.data?.lineChecks ?? []).blocking +
        (requestQuery.data?.customerIssues.length ?? 0);
    const resolveDisabledReason = isDirty
        ? t('review.resolutions.saveFirst')
        : saving.isPending ||
            deciding ||
            resolving.isPending ||
            resolvingCustomer.isPending ||
            productSuggestions.isPending ||
            productMatches.isPending
          ? t('review.resolutions.busy')
          : null;
    const failedTarget = resolving.isError ? resolving.variables?.target : undefined;
    const conversionError =
        failedTarget?.action === 'CONFIRM_CONVERSION'
            ? {
                  lineNumber: failedTarget.lineNumber,
                  message: getSafeErrorMessage(resolving.error) || t('review.resolutions.failed'),
              }
            : undefined;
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

    /** Validate, save corrections and accept directly; backend validation remains authoritative. */
    function accept(allowDuplicate = false) {
        if (
            !editable ||
            !savedPO ||
            !draft ||
            saving.isPending ||
            deciding ||
            rejectOpen ||
            (allowDuplicate ? !duplicateOrder : duplicateOrder !== null) ||
            decisionInFlightRef.current
        ) {
            return;
        }
        const patchResult = validateReviewPatch(savedPO, draft);
        const errors: Record<string, string> = patchResult.success ? {} : { ...patchResult.errors };
        for (const issue of acceptanceIssues(draft)) {
            const lineField = /\]\.(productCode|uom|unitPrice|taxRate)$/.exec(issue.path)?.[1] as
                'productCode' | 'uom' | 'unitPrice' | 'taxRate' | undefined;
            const requiredKey =
                issue.path === 'poNumber'
                    ? 'poNumber'
                    : issue.path === 'poDate'
                      ? 'poDate'
                      : issue.path === 'buyer.name'
                        ? 'customerName'
                        : issue.path === 'supplier.name'
                          ? 'supplierName'
                          : (lineField ?? 'description');
            errors[issue.path] =
                issue.kind === 'required'
                    ? t(`review.validation.required.${requiredKey}`)
                    : t(`review.decision.validation.${issue.kind}`);
        }
        if (Object.keys(errors).length) {
            showValidationErrors(errors);
            return;
        }
        setValidationErrors({});
        accepting.reset();
        setAcceptPhase(isDirty ? 'saving' : 'accepting');
        decisionInFlightRef.current = true;
        accepting.mutate(allowDuplicate, {
            onSettled: () => {
                decisionInFlightRef.current = false;
            },
        });
    }

    function openRejection() {
        if (!editable || saving.isPending || deciding || duplicateOrder || decisionInFlightRef.current) return;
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
        if (accepting.isError) accepting.reset();
        setDraft((previous) => (previous ? updateField(previous, path, value) : previous));
        setValidationErrors((previous) => {
            const next = { ...previous };
            delete next[path];
            return next;
        });
    }
    function changeItems(items: ExtractedPO['items']) {
        if (!editable || isReadOnly) return;
        if (accepting.isError) accepting.reset();
        setDraft((previous) => (previous ? { ...previous, items } : previous));
        setValidationErrors((previous) => {
            const next: Record<string, string> = {};
            for (const [path, message] of Object.entries(previous)) {
                const match = /^items\[(\d+)\](\..+)$/.exec(path);
                if (match && draft) {
                    const original = draft.items[Number(match[1])];
                    const index = items.findIndex((item) => item.lineNumber === original?.lineNumber);
                    if (index < 0) continue;
                    const nextPath = `items[${index}]${match[2]}`;
                    if (poValueAtPath(draft, path) !== poValueAtPath({ ...draft, items }, nextPath)) continue;
                    next[nextPath] = message;
                } else if (path !== 'items' || items.length === draft?.items.length) {
                    next[path] = message;
                }
            }
            return next;
        });
    }
    function save() {
        if (!savedPO || !draft || !editable || !isDirty || isReadOnly) return;
        if (accepting.isError) accepting.reset();
        const result = validateReviewPatch(savedPO, draft);
        if (!result.success) {
            showValidationErrors(result.errors);
            return;
        }
        setValidationErrors({});
        saving.mutate(result.patch);
    }
    function warningFor(path: string): string | undefined {
        const messages = visibleWarnings
            .filter((warning) => warning.field === path)
            .map((warning) => {
                if (warning.code === 'total_mismatch') return t('review.validation.totalsWarning');
                if (warning.code === 'invalid_quantity') return t('review.decision.validation.positive');
                if (warning.code === 'missing_items') return t('review.decision.validation.atLeastOne');
                if (warning.message === 'Required information is missing.')
                    return t('review.decision.validation.required');
                return warning.message;
            });
        return messages.length ? [...new Set(messages)].join(' ') : undefined;
    }

    const request = requestQuery.data;
    // Names the PO in the reject and leave-without-saving dialogs.
    const dialogSubject = request
        ? { title: request.po.buyer.name || request.reference, detail: request.po.poNumber ?? undefined }
        : undefined;
    const isProcessing = request?.status === 'PROCESSING';
    const extractionFailed = request?.status === 'FAILED';
    const showForm = !isProcessing && !extractionFailed;
    function sectionErrors(paths: readonly string[]): number {
        return Object.keys(validationErrors).filter((path) =>
            paths.some((prefix) => path === prefix || path.startsWith(`${prefix}.`) || path.startsWith(`${prefix}[`)),
        ).length;
    }

    function toggleSection(id: ReviewSectionId) {
        setSectionDisclosure((current) => {
            const collapsed = new Set(current.collapsed);
            if (collapsed.has(id)) collapsed.delete(id);
            else collapsed.add(id);
            return { ...current, collapsed };
        });
    }

    const visibleWarnings =
        savedPO && draft ? activeReviewWarnings(savedPO, draft, request?.extractionWarnings ?? []) : [];
    function warningLabel(path: string): string {
        const match = /^items\[(\d+)\]\.(.+)$/.exec(path);
        if (match) {
            const config = itemFieldConfig.find((field) => field.key === match[2]);
            return t('review.warnings.lineField', {
                number: draft?.items[Number(match[1])]?.lineNumber,
                field: config ? t(config.titleKey) : t('review.items.product'),
            });
        }
        if (path === 'items') return t('review.sections.itemsTotals');
        const field = [
            ...poFields,
            ...buyerFields,
            ...supplierFields,
            ...addressFields,
            ...totalFields,
            ...termsFields,
        ].find((field) => field.path === path);
        return field ? t(field.labelKey) : t('review.editor.title');
    }
    function goToWarning(path: string) {
        const section = reviewSectionIds.find((id) =>
            reviewSectionPaths[id].some(
                (prefix) => path === prefix || path.startsWith(`${prefix}.`) || path.startsWith(`${prefix}[`),
            ),
        );
        if (section) {
            setSectionDisclosure((current) => {
                const collapsed = new Set(current.collapsed);
                collapsed.delete(section);
                return { ...current, collapsed };
            });
        }
        setWarningTarget((current) => ({ path, revision: (current?.revision ?? 0) + 1 }));
    }
    function showValidationErrors(errors: Record<string, string>) {
        setValidationErrors(errors);
        setWarningsExpanded(true);
        const firstPath = Object.keys(errors)[0];
        if (firstPath) goToWarning(firstPath);
    }
    function validationMessage(path: string, error: string): string {
        const itemKey = /^items\[\d+\]\.(.+)$/.exec(path)?.[1];
        const itemConfig = itemFieldConfig.find((field) => field.key === itemKey);
        const label = itemConfig ? t(itemConfig.titleKey) : warningLabel(path);
        if (error.startsWith('too_long:')) {
            return path.endsWith('.address')
                ? t('review.validation.addressLength')
                : t('review.validation.length', { count: Number(error.split(':')[1]) });
        }
        if (error.startsWith('decimal_places:')) {
            return t('review.validation.precision', { count: Number(error.split(':')[1]) });
        }
        if (error === 'invalid_number') return t('review.validation.number', { field: label.toLowerCase() });
        if (error === 'number_too_large') return t('review.validation.numberTooLarge');
        if (error === 'invalid_date') return t('review.validation.date', { field: label });
        return error;
    }
    const fieldErrors = Object.fromEntries(
        Object.entries(validationErrors).map(([path, error]) => [path, validationMessage(path, error)]),
    );
    const hasValidationErrors = Object.keys(fieldErrors).length > 0;
    const summaryEntries = [
        ...Object.entries(fieldErrors).map(([path, message]) => ({ path, message, error: true })),
        ...[...new Set(visibleWarnings.map((warning) => warning.field))]
            .filter((path) => !fieldErrors[path])
            .map((path) => ({ path, message: warningFor(path), error: false })),
    ];

    return (
        <div className="po-review-screen">
            <header className="po-review-page-top">
                <div className="po-review-page-customer">
                    <Link
                        to="/requests"
                        className="po-review-return"
                        aria-label={t('navigation.backToRequests')}
                        title={t('navigation.backToRequests')}
                    >
                        <ArrowLeft size={20} aria-hidden="true" />
                    </Link>
                    {request && <CustomerAvatar name={request.po.buyer.name?.trim() || ''} />}
                    <div className="po-review-page-title">
                        <h1>
                            {request
                                ? request.po.buyer.name?.trim() ||
                                  t(showForm ? 'review.customerNotProvided' : 'pages.requestReview.title')
                                : t('pages.requestReview.title')}
                        </h1>
                        {request && (
                            <div className="po-review-page-badges">
                                {request.po.poNumber?.trim() && (
                                    <Chip color="default" variant="soft" size="sm">
                                        {request.po.poNumber.trim()}
                                    </Chip>
                                )}
                                <StatusChip status={request.status} />
                            </div>
                        )}
                    </div>
                </div>
                {request && (
                    <div className="po-review-page-meta">
                        {request.status === 'ACCEPTED' && request.purchaseOrderId && (
                            <Link
                                className="po-review-confirmed-link"
                                to={`/purchase-orders/${request.purchaseOrderId}`}
                            >
                                {t('review.decision.accept.viewOrder')}
                                <Link2 size={15} aria-hidden="true" />
                            </Link>
                        )}
                    </div>
                )}
            </header>
            {!validId ? (
                <div className="po-review-center-message" role="alert">
                    {t('review.invalidRequest')}
                </div>
            ) : requestQuery.isPending ? (
                <div className="po-review-center-message" role="status">
                    <Spinner size="lg" />
                    {t('review.loading')}
                </div>
            ) : requestQuery.isError && !request ? (
                <div className="po-review-center-message">
                    <ErrorState error={requestQuery.error} onRetry={() => void requestQuery.refetch()} />
                </div>
            ) : (
                request &&
                draft && (
                    <ResizableReviewWorkspace
                        document={
                            <Suspense
                                fallback={
                                    <div className="po-review-document-panel po-review-pdf-message" role="status">
                                        <Spinner size="sm" />
                                        {t('review.document.loading')}
                                    </div>
                                }
                            >
                                <RequestDocumentViewer request={request} />
                            </Suspense>
                        }
                    >
                        <section className="po-review-editor-panel" aria-label={t('review.editor.title')}>
                            <div className="po-review-pane-heading po-review-editor-heading">
                                <div className="po-review-pane-heading-info">
                                    <span className="po-review-pane-symbol">
                                        <ClipboardList size={18} aria-hidden="true" />
                                    </span>
                                    <div className="po-review-pane-heading-copy">
                                        <h2>{t('review.editor.title')}</h2>
                                    </div>
                                </div>
                                <div className="po-review-editor-heading-actions">
                                    {showForm && summaryEntries.length > 0 && (
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            className="po-review-warning-total"
                                            aria-expanded={warningsExpanded}
                                            aria-controls={warningsSummaryId}
                                            onPress={() => {
                                                setWarningsExpanded(!warningsExpanded);
                                                if (!warningsExpanded) {
                                                    requestAnimationFrame(() =>
                                                        warningsSummaryRef.current?.scrollIntoView?.({
                                                            block: 'nearest',
                                                        }),
                                                    );
                                                }
                                            }}
                                        >
                                            {hasValidationErrors ? (
                                                <CircleAlert
                                                    size={15}
                                                    className="po-review-error-icon"
                                                    aria-hidden="true"
                                                />
                                            ) : (
                                                <AlertTriangle
                                                    size={15}
                                                    className="po-review-warning-icon"
                                                    aria-hidden="true"
                                                />
                                            )}
                                            {t(
                                                hasValidationErrors
                                                    ? 'review.warnings.attention'
                                                    : 'review.warnings.count',
                                                { count: summaryEntries.length },
                                            )}
                                            <ChevronDown
                                                size={13}
                                                className={warningsExpanded ? undefined : 'is-collapsed'}
                                                aria-hidden="true"
                                            />
                                        </Button>
                                    )}
                                    {showForm && (
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            onPress={() =>
                                                setSectionDisclosure({
                                                    collapsed: new Set(allSectionsExpanded ? reviewSectionIds : []),
                                                    validationCycle: validationErrors,
                                                })
                                            }
                                        >
                                            {t(
                                                allSectionsExpanded
                                                    ? 'review.sections.collapseAll'
                                                    : 'review.sections.expandAll',
                                            )}
                                        </Button>
                                    )}
                                </div>
                            </div>
                            {showForm && summaryEntries.length > 0 && (
                                <div
                                    id={warningsSummaryId}
                                    ref={warningsSummaryRef}
                                    className="po-review-warning-summary"
                                    role="region"
                                    aria-label={t('review.warnings.summary')}
                                    hidden={!warningsExpanded}
                                >
                                    <p className="po-review-summary-title" role="status">
                                        {t('review.warnings.attention', { count: summaryEntries.length })}
                                    </p>
                                    <ul>
                                        {summaryEntries.map((entry) => (
                                            <li key={entry.path}>
                                                <button
                                                    type="button"
                                                    onClick={() => goToWarning(entry.path)}
                                                    disabled={saving.isPending || deciding}
                                                >
                                                    {entry.error ? (
                                                        <CircleAlert
                                                            size={16}
                                                            className="po-review-error-icon"
                                                            role="img"
                                                            aria-label={t('review.warnings.error')}
                                                        />
                                                    ) : (
                                                        <AlertTriangle
                                                            size={16}
                                                            className="po-review-warning-icon"
                                                            role="img"
                                                            aria-label={t('review.warnings.warning')}
                                                        />
                                                    )}
                                                    <span>
                                                        <strong>{warningLabel(entry.path)}</strong>
                                                        <span>{entry.message}</span>
                                                    </span>
                                                    <ChevronRight size={15} aria-hidden="true" />
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                            <div className="po-review-editor-scroll" ref={editorScrollRef}>
                                {showForm && draftRequestId === request.id && (
                                    <RequestDuplicateBanner
                                        key={request.id}
                                        requestId={request.reference}
                                        customerName={draft.buyer.name}
                                        poNumber={draft.poNumber}
                                    />
                                )}
                                <ContactDetailsSection
                                    details={request.contactSubmission}
                                    collapsed={sectionDisclosure.collapsed.has('contact')}
                                    onToggle={() => toggleSection('contact')}
                                />
                                {!showForm ? (
                                    <div
                                        className="po-review-extraction-state"
                                        role={extractionFailed ? 'alert' : 'status'}
                                    >
                                        {extractionFailed ? (
                                            <CircleAlert
                                                size={28}
                                                className="po-review-error-icon"
                                                aria-hidden="true"
                                            />
                                        ) : (
                                            <Spinner size="lg" />
                                        )}
                                        <h3>
                                            {t(
                                                extractionFailed
                                                    ? 'review.processing.failed'
                                                    : 'review.processing.title',
                                            )}
                                        </h3>
                                        {requestQuery.isError && <p>{t('review.processing.refreshFailed')}</p>}
                                        {extractionFailed &&
                                            request.document.source === 'CONTACT_FORM' &&
                                            request.extraction?.lastErrorMessage && (
                                                <p>{request.extraction.lastErrorMessage}</p>
                                            )}
                                        {(extractionFailed || requestQuery.isError) && (
                                            <Button
                                                size="sm"
                                                variant="secondary"
                                                isDisabled={requestQuery.isFetching}
                                                onPress={() => void requestQuery.refetch()}
                                            >
                                                {t('review.processing.refresh')}
                                            </Button>
                                        )}
                                    </div>
                                ) : (
                                    <>
                                        <CustomerPanel
                                            request={request}
                                            collapsed={sectionDisclosure.collapsed.has('customer')}
                                            onToggle={() => toggleSection('customer')}
                                            onResolve={
                                                editable
                                                    ? (target) => {
                                                          resolvingCustomer.reset();
                                                          setCustomerTarget(target);
                                                      }
                                                    : undefined
                                            }
                                            resolveDisabledReason={resolveDisabledReason}
                                        />
                                        {request.rejectionReason && (
                                            <section
                                                className="po-review-rejection-note"
                                                aria-labelledby={rejectionReasonId}
                                            >
                                                <XCircle size={16} aria-hidden="true" />
                                                <div className="po-review-rejection-content">
                                                    <h2 id={rejectionReasonId}>{t('statuses.rejected')}</h2>
                                                    <p>
                                                        <span className="po-review-rejection-label">
                                                            {t('review.rejectionReason')}:
                                                        </span>
                                                        <span className="po-review-rejection-text">
                                                            {request.rejectionReason}
                                                        </span>
                                                    </p>
                                                </div>
                                            </section>
                                        )}
                                        <ReviewSection
                                            collapsed={sectionDisclosure.collapsed.has('po')}
                                            onToggle={() => toggleSection('po')}
                                            title={t('review.sections.po')}
                                            icon={FileText}
                                        >
                                            <ReviewFields
                                                definitions={poFields}
                                                draft={draft}
                                                isReadOnly={isReadOnly}
                                                displayValue={!editable}
                                                onChange={change}
                                                errors={fieldErrors}
                                            />
                                        </ReviewSection>
                                        <ReviewSection
                                            collapsed={sectionDisclosure.collapsed.has('parties')}
                                            onToggle={() => toggleSection('parties')}
                                            title={t('review.sections.parties')}
                                            icon={Building2}
                                        >
                                            <div className="po-review-grouped-fields">
                                                <div className="po-review-field-groups">
                                                    <ReviewFields
                                                        groupLabel={t('review.sections.buyer')}
                                                        definitions={buyerFields}
                                                        draft={draft}
                                                        isReadOnly={isReadOnly}
                                                        displayValue={!editable}
                                                        onChange={change}
                                                        errors={fieldErrors}
                                                    />
                                                    <ReviewFields
                                                        groupLabel={t('review.sections.supplier')}
                                                        definitions={supplierFields}
                                                        draft={draft}
                                                        isReadOnly={isReadOnly}
                                                        displayValue={!editable}
                                                        onChange={change}
                                                        errors={fieldErrors}
                                                    />
                                                </div>
                                            </div>
                                        </ReviewSection>
                                        <ReviewSection
                                            collapsed={sectionDisclosure.collapsed.has('addresses')}
                                            onToggle={() => toggleSection('addresses')}
                                            title={t('review.sections.billingShipping')}
                                            icon={MapPin}
                                        >
                                            <div className="po-review-grouped-fields">
                                                <div className="po-review-field-groups">
                                                    <ReviewFields
                                                        groupLabel={t('review.sections.billing')}
                                                        definitions={addressFields.filter((field) =>
                                                            field.path.startsWith('billTo.'),
                                                        )}
                                                        draft={draft}
                                                        isReadOnly={isReadOnly}
                                                        displayValue={!editable}
                                                        onChange={change}
                                                        errors={fieldErrors}
                                                    />
                                                    <ReviewFields
                                                        groupLabel={t('review.sections.shipping')}
                                                        definitions={addressFields.filter((field) =>
                                                            field.path.startsWith('shipTo.'),
                                                        )}
                                                        draft={draft}
                                                        isReadOnly={isReadOnly}
                                                        displayValue={!editable}
                                                        onChange={change}
                                                        errors={fieldErrors}
                                                    />
                                                </div>
                                            </div>
                                        </ReviewSection>
                                        <ReviewSection
                                            collapsed={sectionDisclosure.collapsed.has('items')}
                                            onToggle={() => toggleSection('items')}
                                            title={t('review.sections.itemsTotals')}
                                            icon={ReceiptText}
                                        >
                                            {editable && (
                                                <LineChecksSummary checks={request.lineChecks} isDirty={isDirty} />
                                            )}
                                            {editable &&
                                            request.lineChecks.some((check) =>
                                                check.issues.some(
                                                    (issue) => issue === 'MISSING_CODE' || issue === 'NOT_SUPPLIED',
                                                ),
                                            ) ? (
                                                <div className="po-product-match-banner">
                                                    <div className="po-product-match-banner-title">
                                                        <Sparkles size={18} aria-hidden="true" />
                                                        <strong>{t('review.productMatches.banner')}</strong>
                                                    </div>
                                                    <span title={resolveDisabledReason ?? undefined}>
                                                        <Button
                                                            size="sm"
                                                            variant="secondary"
                                                            isDisabled={!!resolveDisabledReason || isReadOnly}
                                                            isPending={productSuggestions.isPending}
                                                            onPress={() => {
                                                                productMatches.reset();
                                                                productSuggestions.mutate();
                                                            }}
                                                        >
                                                            {t(
                                                                productSuggestions.isPending
                                                                    ? 'review.productMatches.finding'
                                                                    : 'review.productMatches.find',
                                                            )}
                                                        </Button>
                                                    </span>
                                                    {productSuggestions.isError && (
                                                        <p className="po-review-decision-error" role="alert">
                                                            {getSafeErrorMessage(productSuggestions.error) ||
                                                                t('review.productMatches.error')}
                                                        </p>
                                                    )}
                                                </div>
                                            ) : null}
                                            <RequestItemsEditor
                                                items={draft.items}
                                                isReadOnly={isReadOnly}
                                                displayValue={!editable}
                                                onChange={changeItems}
                                                errors={fieldErrors}
                                                warningTarget={warningTarget}
                                                lineChecks={request.lineChecks}
                                                resolutions={request.resolutions}
                                                productImages={request.productImages}
                                                onResolve={
                                                    editable
                                                        ? (lineNumber, issue, action, confirmation) => {
                                                              resolving.reset();
                                                              const target = { lineNumber, issue, action };
                                                              if (confirmation) {
                                                                  resolving.mutate({
                                                                      target,
                                                                      productId: null,
                                                                      ...confirmation,
                                                                  });
                                                              } else {
                                                                  setResolveTarget(target);
                                                              }
                                                          }
                                                        : undefined
                                                }
                                                onCreateProduct={
                                                    editable
                                                        ? (lineNumber, issue) => {
                                                              const line = request.po.items.find(
                                                                  (item) => item.lineNumber === lineNumber,
                                                              );
                                                              if (line)
                                                                  setCreateProductTarget({
                                                                      lineNumber,
                                                                      issue,
                                                                      productCode: line.productCode,
                                                                      description: line.description,
                                                                      uom: line.uom,
                                                                      unitPrice: line.unitPrice,
                                                                  });
                                                          }
                                                        : undefined
                                                }
                                                resolveDisabledReason={resolveDisabledReason}
                                                conversionError={conversionError}
                                            />
                                            <div className="po-review-totals" data-review-path="totals" tabIndex={-1}>
                                                <TotalsSummary
                                                    totals={calculateTotals(draft.items)}
                                                    printedGrandTotal={request.printedGrandTotal}
                                                />
                                            </div>
                                        </ReviewSection>
                                        <ReviewSection
                                            collapsed={sectionDisclosure.collapsed.has('terms')}
                                            onToggle={() => toggleSection('terms')}
                                            title={t('review.sections.deliveryTerms')}
                                            icon={CalendarClock}
                                        >
                                            <ReviewFields
                                                definitions={termsFields}
                                                layout="terms"
                                                draft={draft}
                                                isReadOnly={isReadOnly}
                                                displayValue={!editable}
                                                onChange={change}
                                                errors={fieldErrors}
                                            />
                                        </ReviewSection>
                                    </>
                                )}
                            </div>
                            {editable && (
                                <div className="po-review-editor-footer">
                                    {((accepting.isError && !duplicateOrder) || saving.isError) && (
                                        <div className="po-review-save-feedback" role="alert">
                                            <p className="po-review-decision-error">
                                                <CircleAlert size={16} aria-hidden="true" />
                                                {accepting.isError
                                                    ? getSafeErrorMessage(accepting.error) ||
                                                      t(
                                                          acceptPhase === 'saving'
                                                              ? 'review.decision.accept.saveFailed'
                                                              : 'review.decision.accept.failed',
                                                      )
                                                    : getSafeErrorMessage(saving.error) || t('review.save.failed')}
                                            </p>
                                        </div>
                                    )}
                                    {editable && (
                                        <div className="po-review-decision-actions">
                                            <Button
                                                size="sm"
                                                variant="danger-soft"
                                                isDisabled={
                                                    saving.isPending ||
                                                    deciding ||
                                                    productSuggestions.isPending ||
                                                    productMatches.isPending
                                                }
                                                onPress={openRejection}
                                            >
                                                <XCircle size={16} aria-hidden="true" />
                                                {t('review.decision.reject.action')}
                                            </Button>
                                            <div className="po-review-save-accept-actions">
                                                {isDirty && (
                                                    <Button
                                                        size="sm"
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
                                                )}
                                                <Button
                                                    size="sm"
                                                    variant="primary"
                                                    isDisabled={
                                                        saving.isPending ||
                                                        deciding ||
                                                        productSuggestions.isPending ||
                                                        productMatches.isPending ||
                                                        openBlockingIssues > 0
                                                    }
                                                    isPending={accepting.isPending}
                                                    onPress={() => accept()}
                                                >
                                                    {accepting.isPending ? (
                                                        <Spinner size="sm" />
                                                    ) : (
                                                        <CheckCircle2 size={16} aria-hidden="true" />
                                                    )}
                                                    {t(
                                                        accepting.isPending
                                                            ? acceptPhase === 'saving'
                                                                ? 'review.decision.accept.saving'
                                                                : 'review.decision.accept.accepting'
                                                            : 'review.decision.accept.action',
                                                    )}
                                                </Button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </section>
                    </ResizableReviewWorkspace>
                )
            )}
            <Toast.Provider queue={saveToasts} placement="bottom end" />
            <DiscardChangesDialog blocker={blocker} isSaving={saving.isPending || deciding} subject={dialogSubject} />
            {productMatchesOpen && productSuggestions.data && (
                <ProductMatchesDialog
                    lines={productSuggestions.data.lines}
                    pending={productMatches.isPending}
                    error={
                        productMatches.isError
                            ? getSafeErrorMessage(productMatches.error) || t('review.productMatches.applyError')
                            : null
                    }
                    onClose={() => {
                        setProductMatchesOpen(false);
                        productMatches.reset();
                    }}
                    onApply={(body) => productMatches.mutate(body)}
                />
            )}
            <ResolveLineDialog
                target={resolveTarget}
                request={requestQuery.data}
                isPending={resolving.isPending}
                error={
                    resolving.isError ? getSafeErrorMessage(resolving.error) || t('review.resolutions.failed') : null
                }
                onClose={() => setResolveTarget(null)}
                onConfirm={(productId, note, convertTo) => {
                    if (resolveTarget) resolving.mutate({ target: resolveTarget, productId, note, convertTo });
                }}
            />
            <ProductFormDialog
                target={createProductTarget ? { id: null } : null}
                onClose={() => setCreateProductTarget(null)}
                onSaved={() => {}}
                createForLine={
                    createProductTarget
                        ? {
                              name: (createProductTarget.description ?? '').slice(0, 255),
                              reference: {
                                  code: createProductTarget.productCode,
                                  unit: createProductTarget.uom,
                                  price: createProductTarget.unitPrice,
                              },
                              submit: async (product) => {
                                  const updated = await createLineProduct(requestId, createProductTarget.lineNumber, {
                                      issue: createProductTarget.issue,
                                      expectedProductCode: createProductTarget.productCode,
                                      expectedDescription: createProductTarget.description,
                                      product,
                                  });
                                  applyResolution(updated);
                                  void queryClient.invalidateQueries({ queryKey: poQueryKeys.products.all });
                              },
                          }
                        : undefined
                }
            />
            <ResolveCustomerDialog
                target={customerTarget}
                request={requestQuery.data}
                isPending={resolvingCustomer.isPending}
                error={
                    resolvingCustomer.isError
                        ? getSafeErrorMessage(resolvingCustomer.error) || t('review.resolutions.failed')
                        : null
                }
                onClose={() => setCustomerTarget(null)}
                onConfirm={(choice) => {
                    if (customerTarget) resolvingCustomer.mutate({ target: customerTarget, choice });
                }}
            />
            <DuplicateOrderDialog
                order={duplicateOrder}
                isPending={accepting.isPending}
                error={
                    accepting.isError && !(accepting.error instanceof DuplicatePurchaseOrderError)
                        ? getSafeErrorMessage(accepting.error) || t('review.decision.accept.failed')
                        : null
                }
                onClose={() => {
                    if (!accepting.isPending) {
                        setDuplicateOrder(null);
                        accepting.reset();
                    }
                }}
                onConfirm={() => accept(true)}
            />
            <RejectRequestDialog
                isOpen={rejectOpen}
                subject={dialogSubject}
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
