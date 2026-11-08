import { Button, Label, Modal, Radio, RadioGroup, Spinner } from '@heroui/react';
import { CalendarClock, CheckCircle2, MapPin, Plus, Save, Trash2, X, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useBeforeUnload, useBlocker } from 'react-router';
import { formatCalendarDate } from '@/core/date-time/format';
import { calendarDateSchema } from '@/core/date-time/schemas';
import { ApiError } from '@/infra/api/api-error';
import type { AcceptedPlanningLine, DeliveryPlanningDetails } from '@/infra/api/po-automation/contracts/delivery-plans';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { DiscardChangesDialog } from '@/ui/components/discard-changes-dialog';
import { ErrorState } from '@/ui/components/error-state';
import { getSafeErrorMessage } from '@/ui/components/get-safe-error-message';
import { ReviewField } from '../../requests/review/review-field';
import { DeliveryAllocationRows } from './delivery-allocation-rows';
import { DeliveryArrivalField } from './delivery-arrival-field';
import { DeliveryAutoPlan } from './delivery-auto-plan';
import { planningToday, upcomingRequestedDate } from '../delivery-plan-dates';
import {
    addDelivery,
    createPlanDraft,
    makeSingleDelivery,
    planInput,
    quantityUnits,
    secondShipmentRemainder,
    validatePlan,
    type DeliveryDraft,
    type PlanDraft,
    type PlanIssues,
} from '../delivery-plan-draft';
import { useDeliveryPlanning, useDeliveryPlanSave } from '../delivery-plan-queries';
import '../delivery-planning.css';

function PlanningSection({ title, icon: Icon, children }: { title: string; icon: LucideIcon; children: ReactNode }) {
    const headingId = useId();
    return (
        <section className="po-review-section" aria-labelledby={headingId}>
            <h2 id={headingId} className="po-delivery-section-heading">
                <Icon size={17} aria-hidden="true" />
                {title}
            </h2>
            {children}
        </section>
    );
}

function shipmentProblem(delivery: DeliveryDraft, lines: AcceptedPlanningLine[], issues: PlanIssues) {
    const allocationIssue = lines.map((line) => issues[`allocation-${delivery.key}-${line.id}`]).find(Boolean);
    if (allocationIssue) return allocationIssue.key === 'invalidPackQuantity' ? 'checkPackSizes' : 'checkQuantities';
    const noItems = Boolean(issues[`delivery-${delivery.key}`]);
    const noDate = Boolean(issues[`date-${delivery.key}`]);
    if (noItems && noDate) return 'needsQuantitiesAndDate';
    if (noItems) return 'needsQuantities';
    if (noDate) return 'needsDate';
    return null;
}

function Planner({
    initial,
    reload,
    onConfirm,
    instructions,
}: {
    initial: DeliveryPlanningDetails;
    reload: () => Promise<DeliveryPlanningDetails>;
    onConfirm: () => void;
    instructions?: string | null;
}) {
    const { t } = useTranslation(commonNamespace);
    const currentDate = planningToday();
    const [details, setDetails] = useState(initial);
    const [savedDraft, setSavedDraft] = useState(() => createPlanDraft(initial, currentDate));
    const [draft, setDraft] = useState(savedDraft);
    const [selectedIndex, setSelectedIndex] = useState(0);
    const [attempt, setAttempt] = useState<'save' | 'confirm' | null>(null);
    const [feedback, setFeedback] = useState<{ message: string; error?: boolean } | null>(null);
    const [conflict, setConflict] = useState(false);
    const [reloadOpen, setReloadOpen] = useState(false);
    const [reloading, setReloading] = useState(false);
    const [aiBusy, setAiBusy] = useState(false);
    const inFlight = useRef(false);
    const allowNavigation = useRef(false);
    const editorId = useId();
    const save = useDeliveryPlanSave(details.orderId);
    const confirmed = details.plan?.status === 'CONFIRMED';
    const busy = save.isPending || reloading || aiBusy;
    const isDirty = !confirmed && JSON.stringify(draft) !== JSON.stringify(savedDraft);
    const multiple = draft.deliveries.length > 1;
    const delivery = draft.deliveries[selectedIndex];
    const requested = upcomingRequestedDate(details.requestedDeliveryDate, currentDate);
    const availablePoDate = !confirmed && selectedIndex === 0 && !delivery.date ? requested : null;
    const fillableLines =
        !confirmed && selectedIndex === 1 ? Object.keys(secondShipmentRemainder(draft, details.lines)).length : 0;
    const confirmationIssues: PlanIssues = confirmed ? {} : validatePlan(draft, details.lines, true);
    const issues =
        attempt === 'confirm' ? confirmationIssues : attempt ? validatePlan(draft, details.lines, false) : {};
    const hasIssues = Object.keys(issues).length > 0;
    const shipmentProblems = draft.deliveries.map((row) => shipmentProblem(row, details.lines, confirmationIssues));
    const firstProblemIndex = shipmentProblems.findIndex(Boolean);
    const ready = Object.keys(confirmationIssues).length === 0;
    const blocker = useBlocker(
        ({ currentLocation, nextLocation }) =>
            !allowNavigation.current &&
            (isDirty || inFlight.current) &&
            (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search),
    );
    useBeforeUnload(
        useCallback(
            (event: BeforeUnloadEvent) => {
                if (allowNavigation.current || (!isDirty && !inFlight.current)) return;
                event.preventDefault();
                event.returnValue = '';
            },
            [isDirty],
        ),
    );

    function updateDelivery(key: number, update: (delivery: DeliveryDraft, draft: PlanDraft) => DeliveryDraft) {
        setFeedback(null);
        setDraft((current) => ({
            ...current,
            deliveries: current.deliveries.map((delivery) =>
                delivery.key === key ? update(delivery, current) : delivery,
            ),
        }));
    }

    function changeMode(mode: string) {
        setFeedback(null);
        if (mode === 'multiple' && !multiple) {
            setSelectedIndex(1);
            setDraft(addDelivery);
        } else if (mode === 'single' && multiple) {
            setSelectedIndex(0);
            setDraft((current) => makeSingleDelivery(current, details.lines));
        }
    }

    function appendShipment() {
        setFeedback(null);
        setSelectedIndex(draft.deliveries.length);
        setDraft(addDelivery);
    }

    function removeShipment() {
        setFeedback(null);
        const deliveries = draft.deliveries.filter((row) => row.key !== delivery.key);
        setSelectedIndex(Math.min(selectedIndex, deliveries.length - 1));
        setDraft({ ...draft, deliveries, splitReason: deliveries.length > 1 ? draft.splitReason : null });
    }

    function adopt(next: DeliveryPlanningDetails) {
        const nextDraft = createPlanDraft(next, currentDate);
        setDetails(next);
        setSavedDraft(nextDraft);
        setDraft(nextDraft);
        setSelectedIndex((index) => Math.min(index, nextDraft.deliveries.length - 1));
        setAttempt(null);
        setConflict(false);
    }

    // A cached draft may reopen before its latest server revision arrives. Keep any local edits.
    if (!isDirty && !busy && (initial.plan?.revision ?? 0) > (details.plan?.revision ?? 0)) {
        adopt(initial);
        setFeedback(null);
    }

    async function submit(confirm: boolean) {
        if (inFlight.current || confirmed || conflict) return;
        setAttempt(confirm ? 'confirm' : 'save');
        setFeedback(null);
        const validation = confirm ? confirmationIssues : validatePlan(draft, details.lines, false);
        if (Object.keys(validation).length > 0) {
            if (!shipmentProblem(delivery, details.lines, validation)) {
                const index = draft.deliveries.findIndex((row) => shipmentProblem(row, details.lines, validation));
                if (index >= 0) setSelectedIndex(index);
            }
            return;
        }
        inFlight.current = true;
        try {
            const next = await save.mutateAsync({ body: planInput(details, draft), confirm });
            adopt(next);
            if (confirm) {
                allowNavigation.current = true;
                onConfirm();
            } else {
                setFeedback({ message: t('deliveryPlanning.savedDraft') });
            }
        } catch (error) {
            const stale =
                error instanceof ApiError &&
                (error.code === 'delivery_plans.stale_revision' || error.code === 'delivery_plans.already_confirmed');
            setConflict(stale);
            setFeedback({
                error: true,
                message: stale
                    ? t('deliveryPlanning.stale')
                    : getSafeErrorMessage(error) ||
                      t(confirm ? 'deliveryPlanning.confirmFailure' : 'deliveryPlanning.saveFailure'),
            });
        } finally {
            inFlight.current = false;
        }
    }

    async function reloadPlan() {
        if (inFlight.current) return;
        setReloadOpen(false);
        setReloading(true);
        inFlight.current = true;
        try {
            adopt(await reload());
            setFeedback(null);
        } catch (error) {
            setFeedback({ error: true, message: getSafeErrorMessage(error) || t('deliveryPlanning.reloadFailure') });
        } finally {
            inFlight.current = false;
            setReloading(false);
        }
    }

    function issueText(key: string) {
        const issue = issues[key];
        return issue && t(`deliveryPlanning.${issue.key}`, issue.values);
    }

    function readinessText() {
        // A confirmed plan already says so in the page header, so nothing is repeated here.
        if (confirmed) return null;
        if (ready) return t('deliveryPlanning.readyToConfirm', { count: draft.deliveries.length });
        const firstProblem = shipmentProblems[firstProblemIndex];
        if (firstProblem) {
            if (multiple) return null;
            return t('deliveryPlanning.shipmentNeeds', {
                shipment: t('deliveryPlanning.delivery', { number: firstProblemIndex + 1 }),
                issue: t(`deliveryPlanning.shipmentStatus.${firstProblem}`),
            });
        }
        const remainingIssues = Object.values(confirmationIssues);
        if (remainingIssues.some(({ key }) => key === 'excessQuantity')) return t('deliveryPlanning.reviewExcess');
        if (remainingIssues.some(({ key }) => key === 'incompleteQuantity'))
            return t('deliveryPlanning.reviewUnassigned');
        if (confirmationIssues.splitReason) return t('deliveryPlanning.missingSplitReason');
        return t('deliveryPlanning.reviewPacking');
    }

    const readiness = readinessText();

    return (
        <>
            <div className="po-review-editor-scroll">
                <PlanningSection title={t('deliveryPlanning.orderSummary')} icon={MapPin}>
                    <div className="po-review-section-body po-delivery-order-fields">
                        <ReviewField
                            label={t('deliveryPlanning.destination')}
                            path="shipToAddress"
                            value={[details.shipToName, details.shipToAddress].filter(Boolean).join('\n')}
                            onChange={() => undefined}
                            isReadOnly
                            displayValue
                        />
                        <ReviewField
                            label={t('deliveryPlanning.requestedDate')}
                            path="requestedDeliveryDate"
                            kind="date"
                            value={details.requestedDeliveryDate}
                            onChange={() => undefined}
                            isReadOnly
                            displayValue
                        />
                        {/* The customer's own words about the delivery, kept in view while planning. */}
                        {instructions?.trim() && (
                            <ReviewField
                                label={t('deliveryPlanning.instructions')}
                                path="deliveryInstructions"
                                kind="multiline"
                                value={instructions.trim()}
                                onChange={() => undefined}
                                isReadOnly
                                displayValue
                                className="po-delivery-instructions"
                            />
                        )}
                    </div>
                </PlanningSection>
                <PlanningSection title={t('deliveryPlanning.deliveries')} icon={CalendarClock}>
                    {!confirmed && (
                        <DeliveryAutoPlan
                            instructions={instructions}
                            details={
                                initial.plan && initial.plan.revision > (details.plan?.revision ?? 0)
                                    ? initial
                                    : details
                            }
                            disabled={busy || conflict}
                            onBusyChange={(value) => {
                                inFlight.current = value;
                                setAiBusy(value);
                            }}
                            onConflict={() => {
                                setConflict(true);
                                setFeedback({ error: true, message: t('deliveryPlanning.stale') });
                            }}
                            onApply={(next) => {
                                setDraft(next);
                                setSelectedIndex(0);
                                setAttempt(null);
                                setFeedback(null);
                            }}
                        />
                    )}
                    <div className="po-delivery-mode-row">
                        {confirmed ? (
                            <span className="po-review-field-value">
                                {t(multiple ? 'deliveryPlanning.multiple' : 'deliveryPlanning.single')}
                            </span>
                        ) : (
                            <RadioGroup
                                aria-label={t('deliveryPlanning.arrangement')}
                                orientation="horizontal"
                                value={multiple ? 'multiple' : 'single'}
                                isDisabled={busy}
                                onChange={changeMode}
                            >
                                {(['single', 'multiple'] as const).map((mode) => (
                                    <Radio key={mode} value={mode}>
                                        <Radio.Content>
                                            <Radio.Control className="po-delivery-radio-control">
                                                <Radio.Indicator className="po-delivery-radio-indicator" />
                                            </Radio.Control>
                                            <Label>{t(`deliveryPlanning.${mode}`)}</Label>
                                        </Radio.Content>
                                    </Radio>
                                ))}
                            </RadioGroup>
                        )}
                    </div>
                    <div className="po-delivery-shipment-workspace" data-multiple={multiple}>
                        {multiple && (
                            <aside className="po-delivery-shipment-list" aria-labelledby={`${editorId}-list`}>
                                <h3 id={`${editorId}-list`}>{t('deliveryPlanning.shipments')}</h3>
                                <ul>
                                    {draft.deliveries.map((row, index) => {
                                        const labelId = `${editorId}-shipment-${row.key}`;
                                        const problem = shipmentProblems[index];
                                        const count = Object.values(row.quantities).filter(
                                            (value) => (quantityUnits(value) ?? 0n) > 0n,
                                        ).length;
                                        const summary = [
                                            row.date && formatCalendarDate(calendarDateSchema.parse(row.date)),
                                            count > 0 && t('deliveryPlanning.productCount', { count }),
                                        ]
                                            .filter(Boolean)
                                            .join(' · ');
                                        return (
                                            <li key={row.key}>
                                                <Button
                                                    variant="ghost"
                                                    className="po-delivery-shipment-option"
                                                    aria-pressed={selectedIndex === index}
                                                    aria-controls={editorId}
                                                    aria-labelledby={labelId}
                                                    aria-describedby={`${labelId}-details`}
                                                    isDisabled={busy}
                                                    onPress={() => setSelectedIndex(index)}
                                                >
                                                    <span id={labelId} className="po-delivery-shipment-name">
                                                        {t('deliveryPlanning.delivery', { number: index + 1 })}
                                                    </span>
                                                    <span
                                                        id={`${labelId}-details`}
                                                        className="po-delivery-shipment-meta"
                                                    >
                                                        {summary}
                                                        {problem && (
                                                            <span className="po-delivery-shipment-problem">
                                                                {summary && ' · '}
                                                                {t(`deliveryPlanning.shipmentStatus.${problem}`)}
                                                            </span>
                                                        )}
                                                    </span>
                                                </Button>
                                            </li>
                                        );
                                    })}
                                </ul>
                                {!confirmed && (
                                    <Button size="sm" variant="ghost" isDisabled={busy} onPress={appendShipment}>
                                        <Plus size={15} aria-hidden="true" />
                                        {t('deliveryPlanning.addDelivery')}
                                    </Button>
                                )}
                            </aside>
                        )}
                        <section
                            id={editorId}
                            className="po-delivery-shipment-editor"
                            aria-labelledby={`${editorId}-heading`}
                        >
                            <div className="po-delivery-shipment-heading">
                                <h3 id={`${editorId}-heading`}>
                                    {t('deliveryPlanning.delivery', { number: selectedIndex + 1 })}
                                </h3>
                                {!confirmed && multiple && (
                                    <Button
                                        size="sm"
                                        variant="ghost"
                                        isDisabled={busy}
                                        onPress={removeShipment}
                                        aria-label={t('deliveryPlanning.removeDelivery', { number: selectedIndex + 1 })}
                                    >
                                        <Trash2 size={15} aria-hidden="true" />
                                        {t('deliveryPlanning.removeShipment')}
                                    </Button>
                                )}
                            </div>
                            <div className="po-delivery-shipment-fields">
                                <DeliveryArrivalField
                                    key={delivery.key}
                                    path={`deliveries[${selectedIndex}].plannedDeliveryDate`}
                                    value={delivery.date}
                                    onChange={(date) => updateDelivery(delivery.key, (row) => ({ ...row, date }))}
                                    isReadOnly={busy || confirmed}
                                    displayValue={confirmed}
                                    fromPurchaseOrder={selectedIndex === 0 && delivery.date === requested?.toString()}
                                    availablePoDate={availablePoDate}
                                    error={issueText(`date-${delivery.key}`)}
                                />
                                <ReviewField
                                    className="po-delivery-compact-textarea"
                                    label={t('deliveryPlanning.notes')}
                                    path={`deliveries[${selectedIndex}].notes`}
                                    kind="multiline"
                                    value={delivery.notes}
                                    onChange={(notes) => updateDelivery(delivery.key, (row) => ({ ...row, notes }))}
                                    isReadOnly={busy || confirmed}
                                    displayValue={confirmed}
                                    placeholder={t('deliveryPlanning.notesPlaceholder')}
                                    maxLength={10000}
                                />
                            </div>
                            {fillableLines > 0 && (
                                <div className="po-delivery-remaining-shortcut">
                                    <Button
                                        size="sm"
                                        variant="secondary"
                                        aria-describedby={`${editorId}-remaining`}
                                        isDisabled={busy}
                                        onPress={() =>
                                            updateDelivery(delivery.key, (row, current) => ({
                                                ...row,
                                                quantities: {
                                                    ...row.quantities,
                                                    ...secondShipmentRemainder(current, details.lines),
                                                },
                                            }))
                                        }
                                    >
                                        {t('deliveryPlanning.assignRemaining')}
                                    </Button>
                                    <span id={`${editorId}-remaining`} className="po-delivery-field-hint">
                                        {t('deliveryPlanning.assignRemainingHint', { count: fillableLines })}
                                    </span>
                                </div>
                            )}
                            <DeliveryAllocationRows
                                lines={details.lines}
                                draft={draft}
                                deliveryIndex={selectedIndex}
                                issues={issues}
                                readOnly={confirmed}
                                busy={busy}
                                onQuantityChange={(lineId, value) =>
                                    updateDelivery(delivery.key, (row) => ({
                                        ...row,
                                        quantities: { ...row.quantities, [lineId]: value },
                                    }))
                                }
                            />
                            {issueText(`delivery-${delivery.key}`) && (
                                <p className="po-delivery-field-error">{issueText(`delivery-${delivery.key}`)}</p>
                            )}
                        </section>
                    </div>
                    {multiple && (
                        <ReviewField
                            className="po-delivery-split-reason po-delivery-compact-textarea"
                            label={t('deliveryPlanning.splitReason')}
                            path="splitReason"
                            kind="multiline"
                            value={draft.splitReason}
                            onChange={(splitReason) => {
                                setFeedback(null);
                                setDraft((current) => ({ ...current, splitReason }));
                            }}
                            isReadOnly={busy || confirmed}
                            displayValue={confirmed}
                            required={!confirmed}
                            placeholder={t('deliveryPlanning.splitReasonPlaceholder')}
                            maxLength={10000}
                            error={issueText('splitReason')}
                        />
                    )}
                </PlanningSection>
            </div>
            <footer className="po-review-editor-footer">
                <div className="po-review-save-feedback">
                    {!conflict && readiness && (
                        <span role="status" className="po-delivery-readiness" data-ready={ready}>
                            {readiness}
                        </span>
                    )}
                    {feedback ? (
                        <span
                            role={feedback.error ? 'alert' : 'status'}
                            className={feedback.error ? 'po-review-save-error' : undefined}
                        >
                            {feedback.message}
                        </span>
                    ) : hasIssues ? (
                        <span className="po-review-save-error">{t('deliveryPlanning.fixErrors')}</span>
                    ) : null}
                    {conflict && (
                        <Button
                            size="sm"
                            variant="ghost"
                            isDisabled={busy}
                            onPress={() => (isDirty ? setReloadOpen(true) : void reloadPlan())}
                        >
                            {t('deliveryPlanning.reload')}
                        </Button>
                    )}
                </div>
                {!confirmed && (
                    <div className="po-review-decision-actions">
                        <Button
                            size="sm"
                            variant="secondary"
                            isDisabled={busy || conflict || (!isDirty && details.plan !== null)}
                            isPending={save.isPending && !save.variables?.confirm}
                            onPress={() => void submit(false)}
                        >
                            <Save size={15} aria-hidden="true" />
                            {t('deliveryPlanning.saveDraft')}
                        </Button>
                        <Button
                            size="sm"
                            variant="primary"
                            isDisabled={busy || conflict}
                            isPending={save.isPending && save.variables?.confirm}
                            onPress={() => void submit(true)}
                        >
                            <CheckCircle2 size={15} aria-hidden="true" />
                            {t('deliveryPlanning.confirm')}
                        </Button>
                    </div>
                )}
            </footer>
            <DiscardChangesDialog blocker={blocker} isSaving={busy} />
            <Modal>
                <Modal.Backdrop isOpen={reloadOpen} onOpenChange={setReloadOpen}>
                    <Modal.Container size="sm" placement="center">
                        <Modal.Dialog aria-label={t('deliveryPlanning.reloadTitle')}>
                            <Modal.Header>
                                <Modal.Heading>{t('deliveryPlanning.reloadTitle')}</Modal.Heading>
                            </Modal.Header>
                            <Modal.Body>
                                <p className="po-review-navigation-description">
                                    {t('deliveryPlanning.reloadDescription')}
                                </p>
                            </Modal.Body>
                            <Modal.Footer>
                                <Button variant="secondary" onPress={() => setReloadOpen(false)}>
                                    {t('review.navigation.stay')}
                                </Button>
                                <Button variant="danger" onPress={() => void reloadPlan()}>
                                    {t('deliveryPlanning.reloadDiscard')}
                                </Button>
                            </Modal.Footer>
                        </Modal.Dialog>
                    </Modal.Container>
                </Modal.Backdrop>
            </Modal>
        </>
    );
}

export function DeliveryPlanningPanel({
    orderId,
    id,
    onClose,
    instructions,
}: {
    orderId: number;
    id: string;
    onClose: () => void;
    instructions?: string | null;
}) {
    const { t } = useTranslation(commonNamespace);
    const query = useDeliveryPlanning(orderId);
    const heading = useRef<HTMLHeadingElement>(null);
    const titleId = useId();
    useEffect(() => heading.current?.focus({ preventScroll: true }), []);
    return (
        <section className="po-review-document-panel po-delivery-planning-panel" id={id} aria-labelledby={titleId}>
            <div className="po-review-pane-heading">
                <div className="po-review-pane-heading-info">
                    <span className="po-review-pane-symbol">
                        <CalendarClock size={17} aria-hidden="true" />
                    </span>
                    <div className="po-review-pane-heading-copy">
                        <h2 id={titleId} ref={heading} tabIndex={-1}>
                            {t('deliveryPlanning.title')}
                        </h2>
                    </div>
                </div>
                <Button
                    size="sm"
                    variant="ghost"
                    isIconOnly
                    aria-label={t('deliveryPlanning.panel.close')}
                    onPress={onClose}
                >
                    <X size={17} aria-hidden="true" />
                </Button>
            </div>
            {query.data ? (
                <Planner
                    instructions={instructions}
                    key={orderId}
                    initial={query.data}
                    onConfirm={onClose}
                    reload={async () => {
                        const refreshed = await query.refetch({ throwOnError: true });
                        if (!refreshed.data) throw new Error('Missing refreshed delivery plan.');
                        return refreshed.data;
                    }}
                />
            ) : query.isError ? (
                <div className="po-review-center-message">
                    <ErrorState error={query.error} onRetry={() => void query.refetch()} />
                </div>
            ) : (
                <div className="po-review-center-message" role="status">
                    <Spinner size="lg" />
                    {t('deliveryPlanning.loading')}
                </div>
            )}
        </section>
    );
}
