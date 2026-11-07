import { Button, Modal, ProgressBar, Tooltip } from '@heroui/react';
import { Check, Copy, Sparkles } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatCalendarDate } from '@/core/date-time/format';
import { calendarDateSchema } from '@/core/date-time/schemas';
import { trimDecimal } from '@/core/formatting/decimal';
import { ApiError } from '@/infra/api/api-error';
import type {
    DeliveryPlanningDetails,
    DeliveryPlanSuggestion,
} from '@/infra/api/po-automation/contracts/delivery-plans';
import { suggestDeliveryPlan } from '@/infra/api/po-automation/delivery-plans';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { ProductImage } from '../../products/components/product-image';
import { planDraftFromSuggestion, validatePlan, type PlanDraft } from '../delivery-plan-draft';

type PlanFailure = { message: string; report: string };

/** Everything the backend said about the failure, as plain text a developer can paste into a ticket. */
function failureReport(failure: unknown, orderId: number): string {
    const lines = ['Auto Plan failed', `Order: ${orderId}`, `Time: ${new Date().toISOString()}`];
    if (failure instanceof ApiError) {
        if (failure.status !== undefined) lines.push(`HTTP status: ${failure.status}`);
        if (failure.code) lines.push(`Code: ${failure.code}`);
        if (failure.title) lines.push(`Title: ${failure.title}`);
        if (failure.detail) lines.push(`Detail: ${failure.detail}`);
        if (failure.requestId) lines.push(`Request ID: ${failure.requestId}`);
        if (!failure.detail && !failure.title) lines.push(`Message: ${failure.message}`);
    } else {
        lines.push(`Message: ${failure instanceof Error ? failure.message : String(failure)}`);
    }
    return lines.join('\n');
}

export function DeliveryAutoPlan({
    details,
    disabled,
    onBusyChange,
    onApply,
    onConflict,
    instructions,
}: {
    details: DeliveryPlanningDetails;
    disabled: boolean;
    onBusyChange: (busy: boolean) => void;
    onApply: (draft: PlanDraft) => void;
    onConflict: () => void;
    instructions?: string | null;
}) {
    const { t } = useTranslation(commonNamespace);
    const [loading, setLoading] = useState(false);
    const [proposal, setProposal] = useState<DeliveryPlanSuggestion | null>(null);
    const [failure, setFailure] = useState<PlanFailure | null>(null);
    const [copied, setCopied] = useState(false);
    const request = useRef<AbortController | null>(null);
    const latest = useRef(details);
    useLayoutEffect(() => {
        latest.current = details;
    }, [details]);
    useEffect(
        () => () => {
            request.current?.abort();
            request.current = null;
        },
        [],
    );
    useEffect(() => {
        if (!copied) return;
        const timer = window.setTimeout(() => setCopied(false), 2000);
        return () => window.clearTimeout(timer);
    }, [copied]);

    function close() {
        request.current?.abort();
        request.current = null;
        setLoading(false);
        setProposal(null);
        onBusyChange(false);
    }

    function mapped(result: DeliveryPlanSuggestion) {
        const draft = planDraftFromSuggestion(result, latest.current);
        if (!draft) {
            onConflict();
            throw new Error('stale');
        }
        if (Object.keys(validatePlan(draft, latest.current.lines, true)).length) throw new Error('invalid');
        return draft;
    }

    async function generate() {
        if (request.current || disabled) return;
        const controller = new AbortController();
        request.current = controller;
        setFailure(null);
        setCopied(false);
        setLoading(true);
        onBusyChange(true);
        try {
            const result = await suggestDeliveryPlan(details.orderId, controller.signal);
            if (request.current !== controller) return;
            if (
                result.orderId !== latest.current.orderId ||
                result.baseRevision !== (latest.current.plan?.revision ?? null) ||
                latest.current.plan?.status === 'CONFIRMED'
            ) {
                onConflict();
                throw new Error('stale');
            }
            if (result.status === 'ready') mapped(result);
            setProposal(result);
        } catch (caught) {
            if (request.current !== controller) return;
            const stale =
                caught instanceof ApiError &&
                (caught.code === 'delivery_plans.stale_revision' || caught.code === 'delivery_plans.already_confirmed');
            if (stale) onConflict();
            setFailure({
                message: t(
                    stale || (caught instanceof Error && caught.message === 'stale')
                        ? 'deliveryPlanning.stale'
                        : 'deliveryPlanning.autoPlan.failure',
                ),
                report: failureReport(caught, details.orderId),
            });
            onBusyChange(false);
        } finally {
            if (request.current === controller) {
                request.current = null;
                setLoading(false);
            }
        }
    }

    function apply() {
        if (!proposal || proposal.status !== 'ready') return;
        try {
            onApply(mapped(proposal));
            close();
        } catch {
            close();
            setFailure({
                message: t('deliveryPlanning.stale'),
                report: 'Auto Plan failed\nThe plan changed before it was applied.',
            });
        }
    }

    async function copyReport() {
        if (!failure) return;
        try {
            await navigator.clipboard.writeText(failure.report);
            setCopied(true);
        } catch {
            // Clipboard access can be refused by the browser; the message stays on screen.
        }
    }

    const hasNotes = proposal?.status === 'ready' && proposal.deliveries.some((shipment) => shipment.notes);

    return (
        <>
            <section
                className={`po-auto-banner${loading ? ' is-loading' : failure ? ' is-error' : ''}`}
                aria-label={t('deliveryPlanning.autoPlan.bannerTitle')}
            >
                <div className="po-auto-banner-row">
                    <div className="po-auto-banner-copy">
                        <Sparkles size={18} aria-hidden="true" />
                        <div>
                            <h3>{t('deliveryPlanning.autoPlan.bannerTitle')}</h3>
                            {loading ? (
                                <p role="status">{t('deliveryPlanning.autoPlan.planning')}</p>
                            ) : (
                                !failure && <p>{t('deliveryPlanning.autoPlan.subtitle')}</p>
                            )}
                        </div>
                    </div>
                    <div className="po-auto-banner-actions">
                        {loading ? (
                            <Button size="sm" variant="secondary" onPress={close}>
                                {t('deliveryPlanning.autoPlan.cancel')}
                            </Button>
                        ) : failure ? (
                            <>
                                <p role="alert" className="po-auto-banner-error">
                                    {failure.message}
                                </p>
                                <div className="po-auto-banner-buttons">
                                    <Button size="sm" variant="secondary" onPress={() => void copyReport()}>
                                        {copied ? (
                                            <Check size={14} aria-hidden="true" />
                                        ) : (
                                            <Copy size={14} aria-hidden="true" />
                                        )}
                                        {t(
                                            copied
                                                ? 'deliveryPlanning.autoPlan.copied'
                                                : 'deliveryPlanning.autoPlan.copy',
                                        )}
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="primary"
                                        isDisabled={disabled}
                                        onPress={() => void generate()}
                                    >
                                        <Sparkles size={14} aria-hidden="true" />
                                        {t('deliveryPlanning.autoPlan.retry')}
                                    </Button>
                                </div>
                            </>
                        ) : (
                            <Tooltip delay={300}>
                                <Button
                                    size="sm"
                                    variant="primary"
                                    isDisabled={disabled || proposal !== null}
                                    onPress={() => void generate()}
                                >
                                    <Sparkles size={14} aria-hidden="true" />
                                    {t('deliveryPlanning.autoPlan.button')}
                                </Button>
                                <Tooltip.Content>{t('deliveryPlanning.autoPlan.tooltip')}</Tooltip.Content>
                            </Tooltip>
                        )}
                    </div>
                </div>
                {loading && (
                    <ProgressBar isIndeterminate aria-label={t('deliveryPlanning.autoPlan.planning')} size="sm">
                        <ProgressBar.Track>
                            <ProgressBar.Fill />
                        </ProgressBar.Track>
                    </ProgressBar>
                )}
            </section>
            <Modal>
                <Modal.Backdrop
                    isOpen={proposal !== null}
                    onOpenChange={(open) => {
                        if (!open) close();
                    }}
                >
                    <Modal.Container size="lg" placement="center">
                        <Modal.Dialog
                            aria-label={t(
                                proposal?.status === 'needs_clarification'
                                    ? 'deliveryPlanning.autoPlan.clarificationTitle'
                                    : 'deliveryPlanning.autoPlan.title',
                            )}
                            className="po-delivery-auto-dialog"
                        >
                            <Modal.Header className="po-delivery-auto-header">
                                <Modal.Heading>
                                    {t(
                                        proposal?.status === 'needs_clarification'
                                            ? 'deliveryPlanning.autoPlan.clarificationTitle'
                                            : 'deliveryPlanning.autoPlan.title',
                                    )}
                                </Modal.Heading>
                                <Modal.CloseTrigger />
                            </Modal.Header>
                            <Modal.Body className="po-delivery-auto-body">
                                {proposal?.status === 'needs_clarification' ? (
                                    <>
                                        {instructions && (
                                            <section className="po-delivery-auto-quote">
                                                <h3>{t('deliveryPlanning.autoPlan.instructions')}</h3>
                                                <p className="po-delivery-auto-notes">{instructions}</p>
                                            </section>
                                        )}
                                        <ul className="po-delivery-auto-issues">
                                            {proposal.issues.map((issue, index) => (
                                                <li key={index}>{issue}</li>
                                            ))}
                                        </ul>
                                    </>
                                ) : (
                                    proposal?.status === 'ready' && (
                                        <>
                                            <dl className="po-delivery-auto-summary">
                                                <div>
                                                    <dt>{t('deliveryPlanning.destination')}</dt>
                                                    <dd className="po-delivery-auto-destination">
                                                        {details.shipToName && <strong>{details.shipToName}</strong>}
                                                        {details.shipToAddress && <span>{details.shipToAddress}</span>}
                                                    </dd>
                                                </div>
                                            </dl>
                                            {instructions && (
                                                <section className="po-delivery-auto-quote">
                                                    <h3>{t('deliveryPlanning.autoPlan.instructions')}</h3>
                                                    <p className="po-delivery-auto-notes">{instructions}</p>
                                                </section>
                                            )}
                                            <table className="po-delivery-auto-table">
                                                <thead>
                                                    <tr>
                                                        <th scope="col">{t('deliveryPlanning.autoPlan.shipment')}</th>
                                                        <th scope="col">{t('deliveryPlanning.plannedArrival')}</th>
                                                        <th scope="col">{t('deliveryPlanning.autoPlan.item')}</th>
                                                        <th scope="col">{t('deliveryPlanning.autoPlan.quantity')}</th>
                                                        {hasNotes && <th scope="col">{t('deliveryPlanning.notes')}</th>}
                                                    </tr>
                                                </thead>
                                                {proposal.deliveries.map((shipment, index) => (
                                                    <tbody key={index}>
                                                        {shipment.items.map((item, itemIndex) => {
                                                            const line = details.lines.find(
                                                                (line) => line.id === item.purchaseOrderItemId,
                                                            );
                                                            return (
                                                                <tr key={item.purchaseOrderItemId}>
                                                                    {itemIndex === 0 && (
                                                                        <>
                                                                            <th
                                                                                scope="row"
                                                                                rowSpan={shipment.items.length}
                                                                            >
                                                                                {t('deliveryPlanning.delivery', {
                                                                                    number: index + 1,
                                                                                })}
                                                                            </th>
                                                                            <td rowSpan={shipment.items.length}>
                                                                                {formatCalendarDate(
                                                                                    calendarDateSchema.parse(
                                                                                        shipment.plannedDeliveryDate,
                                                                                    ),
                                                                                )}
                                                                            </td>
                                                                        </>
                                                                    )}
                                                                    <td>
                                                                        <span className="po-product-inline">
                                                                            <ProductImage
                                                                                size="sm"
                                                                                url={line?.productImageUrl}
                                                                            />
                                                                            {line?.description}
                                                                        </span>
                                                                    </td>
                                                                    <td className="po-delivery-auto-qty">
                                                                        {trimDecimal(item.quantity)} {line?.planningUom}
                                                                    </td>
                                                                    {hasNotes && itemIndex === 0 && (
                                                                        <td
                                                                            rowSpan={shipment.items.length}
                                                                            className="po-delivery-auto-notes"
                                                                        >
                                                                            {shipment.notes}
                                                                        </td>
                                                                    )}
                                                                </tr>
                                                            );
                                                        })}
                                                    </tbody>
                                                ))}
                                            </table>
                                            {proposal.splitReason && (
                                                <section className="po-delivery-auto-reason">
                                                    <h3>{t('deliveryPlanning.splitReason')}</h3>
                                                    <p>{proposal.splitReason}</p>
                                                </section>
                                            )}
                                        </>
                                    )
                                )}
                            </Modal.Body>
                            <Modal.Footer className="po-delivery-auto-footer">
                                <div className="po-delivery-auto-buttons">
                                    <Button variant="secondary" onPress={close}>
                                        {t('deliveryPlanning.autoPlan.cancel')}
                                    </Button>
                                    {proposal?.status === 'ready' && (
                                        <Button variant="primary" onPress={apply}>
                                            {t('deliveryPlanning.autoPlan.apply')}
                                        </Button>
                                    )}
                                </div>
                            </Modal.Footer>
                        </Modal.Dialog>
                    </Modal.Container>
                </Modal.Backdrop>
            </Modal>
        </>
    );
}
