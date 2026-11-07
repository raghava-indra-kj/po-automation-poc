import { describe, expect, it } from 'vitest';
import { ApiError, ApiErrorKind } from '@/infra/api/api-error';
import { parseApiResponse } from '@/infra/api/parse-response';
import { documentStatusSchema } from './documents';
import { extractedPOSchema } from './common';
import { requestDetailsSchema, requestListSchema, reviewPatchSchema } from './requests';
import { orderSummarySchema } from './orders';
import { lineResolutionSchema, resolutionBodySchema, unitConversionSchema } from './resolutions';

const timestamp = '2026-10-09T10:24:00+00:00';

function validPo() {
    return {
        poNumber: 'VRB-PO-2026-1047',
        poDate: '2026-10-07',
        currency: 'INR',
        buyer: { name: 'Velvet Roots', address: null, gstin: null },
        supplier: { name: 'Chromatica Labs', address: null, gstin: null },
        billTo: { name: null, address: null },
        shipTo: { name: null, address: null },
        items: [
            {
                lineNumber: 1,
                productCode: 'HC-1N-100',
                description: 'Hair Color',
                hsnCode: null,
                quantity: '25.000',
                uom: 'pieces',
                packSize: '100 ml',
                unitPrice: '245.0000',
                taxRate: '18.0000',
                lineAmount: '6125.00',
            },
        ],
        totals: {
            subtotal: '6125.00',
            discountAmount: null,
            taxRate: '18.0000',
            taxAmount: '1102.50',
            grandTotal: '7227.50',
        },
        requestedDeliveryDate: null,
        deliveryInstructions: null,
        paymentTerms: null,
        notes: null,
    };
}

describe('PO Automation server contracts', () => {
    it('preserves decimal strings and price-basis confirmation in conversion payloads and history', () => {
        const conversion = unitConversionSchema.parse({
            productId: 1,
            alternateUnit: 'Carton',
            standardUnit: 'Tube',
            factor: '20.000000',
            sourceQuantity: '2.000',
            sourceUnitPrice: '8400.0000',
            quantity: '40.000',
            unitPrice: '420.0000',
            requiresPriceBasisConfirmation: true,
        });
        const action = { issue: 'UNIT_MISMATCH', action: 'CONFIRM_CONVERSION' };
        expect(resolutionBodySchema.parse({ ...action, conversion, priceBasisConfirmed: true }).conversion).toEqual(
            conversion,
        );
        expect(
            lineResolutionSchema.parse({
                ...action,
                id: 1,
                lineNumber: 1,
                field: null,
                oldValue: null,
                newValue: null,
                note: null,
                createdAt: timestamp,
                unitConversion: conversion,
            }).unitConversion,
        ).toEqual(conversion);
    });
    it('requires INR responses and does not allow currency in review changes', () => {
        expect(extractedPOSchema.parse(validPo()).currency).toBe('INR');
        for (const currency of ['USD', 'inr', null]) {
            expect(extractedPOSchema.safeParse({ ...validPo(), currency }).success).toBe(false);
        }
        for (const currency of ['INR', 'USD', null]) {
            expect(reviewPatchSchema.safeParse({ currency }).success).toBe(false);
        }
        expect(reviewPatchSchema.safeParse({ notes: 'Reviewed' }).success).toBe(true);
    });
    it('validates order list delivery and optional terms while supporting older list responses', () => {
        const summary = {
            id: 1,
            sourceRequestId: 2,
            poNumber: 'PO-1',
            poDate: '2026-10-07',
            buyerName: 'Customer',
            supplierName: 'Supplier',
            grandTotal: '100.00',
            currency: 'INR',
            acceptedAt: timestamp,
            itemCount: 2,
        };
        const expanded = {
            ...summary,
            createdAt: timestamp,
            requestedDeliveryDate: '2026-10-15',
            paymentTerms: 'Net 30 days',
            shipToName: 'Warehouse',
            deliveryPlan: { status: 'CONFIRMED', deliveryCount: 2 },
        };
        expect(orderSummarySchema.parse(expanded)).toEqual(expanded);
        expect(orderSummarySchema.parse(summary)).toMatchObject({
            createdAt: null,
            requestedDeliveryDate: null,
            paymentTerms: null,
            shipToName: null,
            deliveryPlan: null,
        });
        expect(
            orderSummarySchema.parse({ ...summary, requestedDeliveryDate: null, paymentTerms: null, shipToName: null }),
        ).toMatchObject({ requestedDeliveryDate: null, paymentTerms: null, shipToName: null });
        expect(orderSummarySchema.safeParse({ ...expanded, requestedDeliveryDate: 'tomorrow' }).success).toBe(false);
        expect(orderSummarySchema.safeParse({ ...expanded, paymentTerms: 30 }).success).toBe(false);
        expect(orderSummarySchema.safeParse({ ...expanded, createdAt: 'tomorrow' }).success).toBe(false);
    });

    it('accepts the actual nullable PO structure and decimal strings without coercion', () => {
        const po = extractedPOSchema.parse(validPo());
        expect(po.items[0].unitPrice).toBe('245.0000');
        expect(po.totals.discountAmount).toBeNull();
    });

    it('rejects invented defaults, numeric decimal responses, extra fields and missing required keys', () => {
        expect(extractedPOSchema.safeParse({ ...validPo(), unsupportedField: true }).success).toBe(false);
        expect(extractedPOSchema.safeParse({ ...validPo(), poDate: undefined }).success).toBe(false);
        expect(
            extractedPOSchema.safeParse({ ...validPo(), totals: { ...validPo().totals, grandTotal: 100 } }).success,
        ).toBe(false);
    });

    it('validates paginated Request summaries using the real backend field names', () => {
        const page = requestListSchema.parse({
            items: [
                {
                    id: 2,
                    reference: 'REQ-7K9M2X8P4Q6D',
                    poNumber: null,
                    poDate: null,
                    buyerName: null,
                    supplierName: null,
                    grandTotal: null,
                    currency: 'INR',
                    status: 'PROCESSING',
                    source: 'GMAIL',
                    documentId: 5,
                    originalFilename: 'po.pdf',
                    receivedAt: timestamp,
                    createdAt: timestamp,
                    itemCount: 0,
                },
            ],
            page: 1,
            pageSize: 20,
            total: 1,
            totalPages: 1,
        });
        expect(page.items[0].grandTotal).toBeNull();
        expect(page.items[0].documentId).toBe(5);
    });

    it('does not accept third document-classification outcomes', () => {
        const status = {
            documentId: 5,
            source: 'UPLOAD',
            originalFilename: 'po.pdf',
            mimeType: 'application/pdf',
            classification: 'PO',
            identificationJobId: 9,
            status: 'SUCCEEDED',
            attemptCount: 1,
            lastErrorCode: null,
            lastErrorMessage: null,
            requestId: 2,
            requestReference: 'REQ-7K9M2X8P4Q6D',
            receivedAt: timestamp,
            extractionJobId: 10,
            extractionStatus: 'PENDING',
            requestStatus: 'PROCESSING',
            downloadJobId: null,
            downloadStatus: null,
        };
        expect(documentStatusSchema.safeParse(status).success).toBe(true);
        expect(documentStatusSchema.safeParse({ ...status, classification: 'UNCERTAIN' }).success).toBe(false);
        expect(
            documentStatusSchema.safeParse({ ...status, classification: null, status: 'NOT_SCHEDULED' }).success,
        ).toBe(true);
    });

    it('requires complete Request details and the backend extraction warning shape', () => {
        const details = requestDetailsSchema.parse({
            contactSubmission: null,
            id: 2,
            reference: 'REQ-7K9M2X8P4Q6D',
            status: 'PENDING_REVIEW',
            document: {
                id: 5,
                source: 'GMAIL',
                originalFilename: 'po.pdf',
                mimeType: 'application/pdf',
                receivedAt: timestamp,
            },
            senderEmail: null,
            emailSubject: null,
            po: validPo(),
            productImages: {},
            lineChecks: [],
            resolutions: [],
            customer: { id: 1, name: 'Velvet Roots', gstin: null },
            shipToAddress: {
                id: 2,
                name: 'Warehouse Two',
                address: 'Peenya, Bengaluru',
                city: null,
                region: null,
                postalCode: null,
                isDefault: true,
            },
            customerIssues: [],
            extractionWarnings: [
                { code: 'missing_required', field: 'buyer.name', message: 'Required information is missing.' },
            ],
            extraction: {
                jobId: 10,
                status: 'SUCCEEDED',
                attemptCount: 1,
                lastErrorCode: null,
                lastErrorMessage: null,
            },
            rejectionReason: null,
            reviewedAt: null,
            purchaseOrderId: null,
            createdAt: timestamp,
            updatedAt: timestamp,
        });
        expect(details.extractionWarnings[0].code).toBe('missing_required');
    });

    it('allows partial header corrections but disallows null item-list replacements or whole-section nulls', () => {
        expect(reviewPatchSchema.safeParse({ buyer: { name: 'Corrected' } }).success).toBe(true);
        expect(
            reviewPatchSchema.safeParse({ items: [{ lineNumber: 1, description: 'A', quantity: '3.000' }] }).success,
        ).toBe(true);
        expect(reviewPatchSchema.safeParse({ buyer: null }).success).toBe(false);
        expect(reviewPatchSchema.safeParse({ items: null }).success).toBe(false);
    });

    it('surfaces malformed response data as a typed API contract failure', () => {
        expect(() => parseApiResponse({ items: [] }, requestListSchema, 'po-automation')).toThrow(ApiError);
        try {
            parseApiResponse({ items: [] }, requestListSchema, 'po-automation');
        } catch (error) {
            expect(error).toBeInstanceOf(ApiError);
            expect((error as ApiError).kind).toBe(ApiErrorKind.InvalidResponse);
        }
    });
});
