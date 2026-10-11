import type { DocumentStatus } from '@/infra/api/po-automation/contracts/documents';

export type DocumentUploadOutcome =
    | { kind: 'identifying'; retryWaiting: boolean }
    | { kind: 'extracting'; retryWaiting: boolean }
    | { kind: 'notPO' }
    | { kind: 'ready'; requestReference: string }
    | { kind: 'failed'; stage: 'identify' | 'extract'; errorCode: string | null; errorMessage: string | null }
    | { kind: 'invalidResult' };

/** Determine stage and terminal result from *backend* state, not guessed progress percentages. */
export function getDocumentUploadOutcome(status: DocumentStatus): DocumentUploadOutcome {
    if (status.status === 'FAILED' || status.extractionStatus === 'FAILED' || status.requestStatus === 'FAILED') {
        return {
            kind: 'failed',
            stage: status.classification === 'PO' ? 'extract' : 'identify',
            errorCode: status.lastErrorCode,
            errorMessage: status.lastErrorMessage,
        };
    }
    if (status.classification === 'NOT_PO' && status.status === 'SUCCEEDED') return { kind: 'notPO' };
    if (status.classification === 'PO') {
        if (status.extractionStatus === 'SUCCEEDED') {
            if (
                status.requestId !== null &&
                status.requestId > 0 &&
                status.requestReference !== null &&
                status.requestStatus === 'PENDING_REVIEW'
            ) {
                return { kind: 'ready', requestReference: status.requestReference };
            }
            return { kind: 'invalidResult' };
        }
        return {
            kind: 'extracting',
            retryWaiting: status.status === 'RETRY_WAIT' || status.extractionStatus === 'RETRY_WAIT',
        };
    }
    if (status.status === 'SUCCEEDED') return { kind: 'invalidResult' };
    return { kind: 'identifying', retryWaiting: status.status === 'RETRY_WAIT' };
}

export function isTerminalDocumentStatus(status: DocumentStatus): boolean {
    const kind = getDocumentUploadOutcome(status).kind;
    return kind === 'ready' || kind === 'notPO' || kind === 'failed' || kind === 'invalidResult';
}
