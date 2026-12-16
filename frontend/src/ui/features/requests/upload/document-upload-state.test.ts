import { describe, expect, it } from 'vitest';
import type { DocumentStatus } from '@/infra/api/po-automation/contracts/documents';
import { getDocumentUploadOutcome, isTerminalDocumentStatus } from './document-upload-state';

function status(patch: Partial<DocumentStatus> = {}): DocumentStatus {
    return {
        documentId: 42,
        source: 'UPLOAD',
        originalFilename: 'order.pdf',
        mimeType: 'application/pdf',
        classification: null,
        identificationJobId: 9,
        status: 'PENDING',
        attemptCount: 0,
        lastErrorCode: null,
        lastErrorMessage: null,
        requestId: null,
        requestReference: patch.requestId ? 'REQ-7K9M2X8P4Q6D' : null,
        receivedAt: '2026-10-09T10:00:00+00:00',
        extractionJobId: null,
        extractionStatus: null,
        requestStatus: null,
        downloadJobId: null,
        downloadStatus: null,
        ...patch,
    };
}

describe('backend-driven document polling outcomes', () => {
    it('identifies the in-progress stages and does not invent completion', () => {
        expect(getDocumentUploadOutcome(status())).toEqual({ kind: 'identifying', retryWaiting: false });
        expect(getDocumentUploadOutcome(status({ status: 'RETRY_WAIT' }))).toEqual({
            kind: 'identifying',
            retryWaiting: true,
        });
        const extract = status({
            classification: 'PO',
            requestId: 12,
            status: 'RUNNING',
            requestStatus: 'PROCESSING',
            extractionStatus: 'RUNNING',
            extractionJobId: 15,
        });
        expect(getDocumentUploadOutcome(extract)).toEqual({ kind: 'extracting', retryWaiting: false });
        expect(isTerminalDocumentStatus(extract)).toBe(false);
    });
    it('never exposes a Request link before the backend returns a valid ID and extraction succeeds', () => {
        const incomplete = status({
            classification: 'PO',
            requestId: 12,
            extractionStatus: 'RUNNING',
            status: 'RUNNING',
        });
        expect(getDocumentUploadOutcome(incomplete).kind).toBe('extracting');
        const completeWithoutRequest = status({
            classification: 'PO',
            extractionStatus: 'SUCCEEDED',
            status: 'SUCCEEDED',
        });
        expect(getDocumentUploadOutcome(completeWithoutRequest).kind).toBe('invalidResult');
        const complete = status({
            classification: 'PO',
            requestId: 12,
            extractionStatus: 'SUCCEEDED',
            requestStatus: 'PENDING_REVIEW',
            status: 'SUCCEEDED',
        });
        expect(getDocumentUploadOutcome(complete)).toEqual({ kind: 'ready', requestReference: 'REQ-7K9M2X8P4Q6D' });
        expect(getDocumentUploadOutcome({ ...complete, requestReference: null }).kind).toBe('invalidResult');
        expect(isTerminalDocumentStatus(complete)).toBe(true);
    });
    it('does not treat NOT_PO as a Request or processing failure', () => {
        const result = status({ classification: 'NOT_PO', status: 'SUCCEEDED' });
        expect(getDocumentUploadOutcome(result)).toEqual({ kind: 'notPO' });
        expect(isTerminalDocumentStatus(result)).toBe(true);
    });
    it('distinguishes failed identification from failed extraction', () => {
        expect(getDocumentUploadOutcome(status({ status: 'FAILED', lastErrorCode: 'ai.timeout' }))).toEqual({
            kind: 'failed',
            stage: 'identify',
            errorCode: 'ai.timeout',
            errorMessage: null,
        });
        const failedExtraction = status({
            classification: 'PO',
            requestId: 16,
            status: 'FAILED',
            requestStatus: 'FAILED',
            extractionStatus: 'FAILED',
            lastErrorCode: 'ai.invalid_schema',
        });
        expect(getDocumentUploadOutcome(failedExtraction)).toEqual({
            kind: 'failed',
            stage: 'extract',
            errorCode: 'ai.invalid_schema',
            errorMessage: null,
        });
        expect(isTerminalDocumentStatus(failedExtraction)).toBe(true);
    });
    it('does not mask an unexpected success with no classification', () => {
        expect(getDocumentUploadOutcome(status({ status: 'SUCCEEDED' }))).toEqual({ kind: 'invalidResult' });
    });
});
