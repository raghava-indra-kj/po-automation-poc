import { useId, useState } from 'react';
import { Button, Chip, Input, Label, Modal, Spinner, TextArea, TextField } from '@heroui/react';
import { CircleAlert, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { RequestDetails } from '@/infra/api/po-automation/contracts/requests';
import {
    allowedCustomerActions,
    type CustomerAction,
    type CustomerIssue,
} from '@/infra/api/po-automation/contracts/resolutions';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { useCustomer, useCustomerMasterList } from '@/ui/features/customers/customers-queries';
import { ResolutionHistory, resolutionActionKey, resolutionIssueKey } from './resolution-history';
import './line-checks.css';

export type CustomerResolveTarget = { issue: CustomerIssue; action: CustomerAction };

/** The customer and delivery address the request is linked to, or the flags and actions to link them. */
export function CustomerPanel({
    request,
    onResolve,
    resolveDisabledReason,
}: {
    request: RequestDetails;
    /** Omitted when the request can no longer be changed. */
    onResolve?: (target: CustomerResolveTarget) => void;
    resolveDisabledReason?: string | null;
}) {
    const { t } = useTranslation(commonNamespace);
    const headingId = useId();
    const { customer, shipToAddress, customerIssues, po } = request;
    const history = request.resolutions.filter((resolution) => resolution.lineNumber === null);
    if (request.status === 'PROCESSING' || request.status === 'FAILED') return null;

    return (
        <section
            className={`po-customer-panel${customerIssues.length ? ' is-flagged' : ''}`}
            aria-labelledby={headingId}
        >
            <h3 id={headingId} className="po-customer-panel-heading">
                <Users size={16} aria-hidden="true" />
                {t('review.customer.title')}
            </h3>
            <div className="po-customer-panel-body">
                <dl className="po-customer-table">
                    <div className="po-customer-table-head" aria-hidden="true">
                        <span>{t('review.customer.columns.item')}</span>
                        <span>{t('review.customer.columns.status')}</span>
                        <span>{t('review.customer.columns.details')}</span>
                    </div>
                    <div>
                        <dt>{t('review.customer.customer')}</dt>
                        <dd className="po-customer-status">
                            <Chip size="sm" variant="soft" color={customer ? 'success' : 'danger'}>
                                {t(customer ? 'review.customer.linked' : 'review.checks.flags.newCustomer')}
                            </Chip>
                        </dd>
                        <dd>
                            {customer ? (
                                <>
                                    <strong>{customer.name}</strong>
                                    {customer.gstin && <span className="po-customer-muted"> · {customer.gstin}</span>}
                                </>
                            ) : (
                                t('review.customer.notInMaster', { name: po.buyer.name || '—' })
                            )}
                        </dd>
                    </div>
                    <div>
                        <dt>{t('review.customer.deliveryAddress')}</dt>
                        <dd className="po-customer-status">
                            <Chip
                                size="sm"
                                variant="soft"
                                color={shipToAddress ? 'success' : customer ? 'danger' : 'default'}
                            >
                                {t(
                                    shipToAddress
                                        ? 'review.customer.linked'
                                        : customer
                                          ? 'review.checks.flags.newAddress'
                                          : 'review.customer.waiting',
                                )}
                            </Chip>
                        </dd>
                        <dd>
                            {shipToAddress ? (
                                <>
                                    {shipToAddress.name && <strong>{shipToAddress.name}: </strong>}
                                    {shipToAddress.address}
                                </>
                            ) : customer ? (
                                t('review.customer.addressNotSaved', { address: po.shipTo.address || '—' })
                            ) : (
                                t('review.customer.afterCustomer')
                            )}
                        </dd>
                    </div>
                </dl>
                {onResolve && customerIssues.length > 0 && (
                    <div className="po-line-check-actions">
                        {customerIssues.map((issue) => (
                            <div
                                key={issue}
                                className="po-line-check-action-row"
                                role="group"
                                aria-label={t('review.resolutions.resolveIssue', {
                                    issue: t(`review.checks.flags.${resolutionIssueKey[issue]}`),
                                })}
                            >
                                <span>{t(`review.checks.flags.${resolutionIssueKey[issue]}`)}</span>
                                <div className="po-line-check-action-buttons">
                                    {allowedCustomerActions[issue].map((action) => (
                                        <Button
                                            key={action}
                                            size="sm"
                                            variant="secondary"
                                            isDisabled={Boolean(resolveDisabledReason)}
                                            onPress={() => onResolve({ issue, action })}
                                        >
                                            {t(`review.resolutions.actions.${resolutionActionKey[action]}`)}
                                        </Button>
                                    ))}
                                </div>
                            </div>
                        ))}
                        {resolveDisabledReason && <p className="po-line-check-hint">{resolveDisabledReason}</p>}
                    </div>
                )}
                {history.length > 0 && (
                    <div className="po-line-check-history">
                        <h5>{t('review.resolutions.title')}</h5>
                        <ResolutionHistory resolutions={history} showLine={false} />
                    </div>
                )}
            </div>
        </section>
    );
}

/** Confirms a customer action; linking asks which customer or address, creating shows what will be created. */
export function ResolveCustomerDialog({
    target,
    request,
    isPending,
    error,
    onClose,
    onConfirm,
}: {
    target: CustomerResolveTarget | null;
    request: RequestDetails | undefined;
    isPending: boolean;
    error: string | null;
    onClose: () => void;
    onConfirm: (choice: { note: string | null; customerId?: number; addressId?: number }) => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const title = target ? t(`review.resolutions.actions.${resolutionActionKey[target.action]}`) : '';
    return (
        <Modal>
            <Modal.Backdrop
                isOpen={target !== null}
                onOpenChange={(open) => {
                    if (!open && !isPending) onClose();
                }}
                isDismissable={!isPending}
                isKeyboardDismissDisabled={isPending}
            >
                <Modal.Container size="sm" placement="center" scroll="inside">
                    <Modal.Dialog
                        aria-label={title}
                        className={`po-review-decision-dialog${
                            target?.action === 'LINK_CUSTOMER' || target?.action === 'LINK_ADDRESS' ? ' is-picker' : ''
                        }`}
                    >
                        <Modal.Header className="po-review-decision-header">
                            <Modal.Heading>{title}</Modal.Heading>
                            {!isPending && <Modal.CloseTrigger />}
                        </Modal.Header>
                        {target && request && (
                            <ResolveCustomerForm
                                key={`${target.issue}-${target.action}`}
                                target={target}
                                request={request}
                                isPending={isPending}
                                error={error}
                                onClose={onClose}
                                onConfirm={onConfirm}
                            />
                        )}
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </Modal>
    );
}

function ResolveCustomerForm({
    target,
    request,
    isPending,
    error,
    onClose,
    onConfirm,
}: {
    target: CustomerResolveTarget;
    request: RequestDetails;
    isPending: boolean;
    error: string | null;
    onClose: () => void;
    onConfirm: (choice: { note: string | null; customerId?: number; addressId?: number }) => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const noteId = useId();
    const [note, setNote] = useState('');
    const [choice, setChoice] = useState<number | null>(null);
    const picking = target.action === 'LINK_CUSTOMER' || target.action === 'LINK_ADDRESS';
    const actionKey = resolutionActionKey[target.action];
    const { po } = request;
    // Creating shows what will be saved; linking needs only the picker.
    const summary =
        target.action === 'CREATE_CUSTOMER'
            ? [
                  { label: t('review.resolutions.summary.customer'), value: po.buyer.name || '—' },
                  { label: t('review.resolutions.summary.gstin'), value: po.buyer.gstin || '—' },
                  { label: t('review.resolutions.summary.location'), value: po.shipTo.name || '—' },
                  { label: t('review.resolutions.summary.address'), value: po.shipTo.address || '—' },
              ]
            : target.action === 'ADD_ADDRESS'
              ? [
                    { label: t('review.resolutions.summary.location'), value: po.shipTo.name || '—' },
                    { label: t('review.resolutions.summary.address'), value: po.shipTo.address || '—' },
                ]
              : null;
    return (
        <>
            <Modal.Body className="po-review-decision-body">
                {summary && (
                    <dl className="po-resolve-summary">
                        {summary.map((row) => (
                            <div key={row.label}>
                                <dt>{row.label}</dt>
                                <dd>{row.value}</dd>
                            </div>
                        ))}
                    </dl>
                )}
                {target.action === 'LINK_CUSTOMER' && (
                    <CustomerPicker selected={choice} onSelect={setChoice} isDisabled={isPending} />
                )}
                {target.action === 'LINK_ADDRESS' && request.customer && (
                    <AddressPicker
                        customerId={request.customer.id}
                        selected={choice}
                        onSelect={setChoice}
                        isDisabled={isPending}
                    />
                )}
                <TextField className="po-review-reject-field" isReadOnly={isPending}>
                    <Label htmlFor={noteId} className="po-review-reject-label">
                        {t('review.resolutions.noteLabel')}
                    </Label>
                    <TextArea
                        id={noteId}
                        variant="secondary"
                        rows={2}
                        maxLength={2000}
                        placeholder={t('review.resolutions.notePlaceholder')}
                        value={note}
                        readOnly={isPending}
                        onChange={(event) => setNote(event.target.value)}
                    />
                </TextField>
                {error && (
                    <p className="po-review-decision-error" role="alert">
                        <CircleAlert size={16} aria-hidden="true" />
                        {error}
                    </p>
                )}
            </Modal.Body>
            <Modal.Footer className="po-review-decision-footer">
                <Button size="sm" variant="secondary" onPress={onClose} isDisabled={isPending}>
                    {t('review.decision.cancel')}
                </Button>
                <Button
                    size="sm"
                    variant="primary"
                    isDisabled={isPending || (picking && choice === null)}
                    isPending={isPending}
                    onPress={() =>
                        onConfirm({
                            note: note.trim() || null,
                            ...(target.action === 'LINK_CUSTOMER' && choice !== null ? { customerId: choice } : {}),
                            ...(target.action === 'LINK_ADDRESS' && choice !== null ? { addressId: choice } : {}),
                        })
                    }
                >
                    {isPending && <Spinner size="sm" />}
                    {t(isPending ? 'review.resolutions.applying' : `review.resolutions.actions.${actionKey}`)}
                </Button>
            </Modal.Footer>
        </>
    );
}

function CustomerPicker({
    selected,
    onSelect,
    isDisabled,
}: {
    selected: number | null;
    onSelect: (id: number) => void;
    isDisabled: boolean;
}) {
    const { t } = useTranslation(commonNamespace);
    const [search, setSearch] = useState('');
    const customers = useCustomerMasterList({ page: 1, search: search.trim() });
    const items = customers.data?.items ?? [];
    return (
        <fieldset className="po-resolve-products" disabled={isDisabled}>
            <legend className="label--required">{t('review.customer.pickCustomer')}</legend>
            <Input
                type="search"
                variant="secondary"
                aria-label={t('customers.filters.search')}
                placeholder={t('customers.filters.searchPlaceholder')}
                value={search}
                maxLength={200}
                onChange={(event) => setSearch(event.target.value)}
            />
            {customers.isPending ? (
                <p role="status">{t('customers.table.loading')}</p>
            ) : items.length === 0 ? (
                <p className="po-resolve-empty">
                    {search.trim()
                        ? t('review.resolutions.noCustomersMatch', { search: search.trim() })
                        : t('review.resolutions.noCustomers')}
                </p>
            ) : (
                <ul>
                    {items.map((customer) => (
                        <li key={customer.id}>
                            <label>
                                <input
                                    type="radio"
                                    name="resolve-customer"
                                    checked={selected === customer.id}
                                    onChange={() => onSelect(customer.id)}
                                />
                                <strong>{customer.name}</strong>
                                {customer.gstin && <span>{customer.gstin}</span>}
                            </label>
                        </li>
                    ))}
                </ul>
            )}
        </fieldset>
    );
}

function AddressPicker({
    customerId,
    selected,
    onSelect,
    isDisabled,
}: {
    customerId: number;
    selected: number | null;
    onSelect: (id: number) => void;
    isDisabled: boolean;
}) {
    const { t } = useTranslation(commonNamespace);
    const customer = useCustomer(customerId);
    const addresses = customer.data?.addresses ?? [];
    return (
        <fieldset className="po-resolve-products" disabled={isDisabled}>
            <legend className="label--required">{t('review.customer.pickAddress')}</legend>
            {customer.isPending ? (
                <p role="status">{t('customers.form.loading')}</p>
            ) : addresses.length === 0 ? (
                <p>{t('review.customer.noAddresses')}</p>
            ) : (
                <ul>
                    {addresses.map((address) => (
                        <li key={address.id}>
                            <label>
                                <input
                                    type="radio"
                                    name="resolve-address"
                                    checked={selected === address.id}
                                    onChange={() => onSelect(address.id)}
                                />
                                <strong>{address.name || t('review.customer.unnamedAddress')}</strong>
                                <span>{address.address}</span>
                            </label>
                        </li>
                    ))}
                </ul>
            )}
        </fieldset>
    );
}
