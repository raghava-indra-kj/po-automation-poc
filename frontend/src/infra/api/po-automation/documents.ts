import { poApiUrl, requestPOApi } from './client';
import { documentStatusSchema, uploadResponseSchema } from './contracts/documents';

export function uploadDocument(file: File) {
    const formData = new FormData();
    formData.append('file', file, file.name);
    return requestPOApi({ method: 'POST', url: '/requests/upload', data: formData }, uploadResponseSchema);
}

export function getDocumentStatus(documentId: number) {
    return requestPOApi({ method: 'GET', url: `/documents/${documentId}/status` }, documentStatusSchema);
}

/** Original documents belong to an identified Request, not an unclassified upload. */
export function originalRequestDocumentUrl(requestId: string | number): string {
    return poApiUrl(`/requests/${encodeURIComponent(requestId)}/document`);
}
