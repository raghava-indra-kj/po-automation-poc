/** File types and default size limit match the FastAPI document-storage configuration. */
export const SUPPORTED_PO_EXTENSIONS = ['pdf', 'docx', 'xlsx'] as const;
export const MAX_PO_UPLOAD_BYTES = 20 * 1024 * 1024;

export type UploadValidationIssue = 'missing' | 'multiple' | 'empty' | 'tooLarge' | 'unsupported' | 'mismatch';

const expectedMime: Record<string, string> = {
    pdf: 'application/pdf',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

const genericMimes = new Set(['application/octet-stream', 'application/zip', 'application/x-zip-compressed']);

/** The backend remains authoritative: it also inspects signatures and Office archive contents. */
export function validatePOUpload(
    file: Pick<File, 'name' | 'size' | 'type'> | null,
    maxBytes = MAX_PO_UPLOAD_BYTES,
): UploadValidationIssue | null {
    if (file === null) return 'missing';
    const extension = file.name.trim().split('.').pop()?.toLowerCase() ?? '';
    if (!Object.hasOwn(expectedMime, extension)) return 'unsupported';
    if (file.size === 0) return 'empty';
    if (file.size > maxBytes) return 'tooLarge';
    const mime = file.type.toLowerCase().trim();
    if (mime && mime !== expectedMime[extension] && !genericMimes.has(mime)) return 'mismatch';
    return null;
}
