import { isAxiosError } from 'axios';
import { ApiError, ApiErrorKind } from '@/infra/api/api-error';
import { duplicateAcceptanceProblemSchema, type DuplicateOrder } from './contracts/requests';

export class DuplicatePurchaseOrderError extends Error {
    readonly order: DuplicateOrder;

    constructor(order: DuplicateOrder, cause?: unknown) {
        super('A purchase order already exists for this customer and PO number.', { cause });
        this.name = 'DuplicatePurchaseOrderError';
        this.order = order;
    }
}

/** Only a validated duplicate conflict can offer the acceptance override. */
export function duplicatePurchaseOrderError(error: unknown): DuplicatePurchaseOrderError | undefined {
    if (
        !(error instanceof ApiError) ||
        error.kind !== ApiErrorKind.Http ||
        error.status !== 409 ||
        error.code !== 'orders.duplicate_po' ||
        !isAxiosError(error.cause)
    )
        return;
    const result = duplicateAcceptanceProblemSchema.safeParse(error.cause.response?.data);
    if (result.success) return new DuplicatePurchaseOrderError(result.data.data, error);
}
