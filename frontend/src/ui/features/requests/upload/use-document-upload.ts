import { useMutation, useQuery } from '@tanstack/react-query';
import { getDocumentStatus, uploadDocument } from '@/infra/api/po-automation/documents';
import { poQueryKeys } from '@/ui/query/po-query-keys';
import { isTerminalDocumentStatus } from './document-upload-state';

export const DOCUMENT_STATUS_POLL_INTERVAL_MS = 2_500;

/** Poll only while the upload dialog is tracking an unfinished document. */
export function useDocumentUploadStatus(documentId: number | null, isOpen: boolean) {
    return useQuery({
        queryKey: poQueryKeys.documents.status(documentId ?? 0),
        queryFn: () => {
            if (documentId === null) throw new Error('No document ID is available for polling.');
            return getDocumentStatus(documentId);
        },
        enabled: isOpen && documentId !== null,
        refetchInterval: (query) => {
            const current = query.state.data;
            return current && isTerminalDocumentStatus(current) ? false : DOCUMENT_STATUS_POLL_INTERVAL_MS;
        },
        refetchIntervalInBackground: false,
    });
}

/** Upload is an explicit mutation, never retried automatically to avoid duplicate submissions. */
export function useUploadDocument() {
    return useMutation({ mutationFn: uploadDocument, retry: false });
}
