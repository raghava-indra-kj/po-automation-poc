import { describe, expect, it } from 'vitest';
import { MAX_PO_UPLOAD_BYTES, validatePOUpload } from './upload-file-validation';

const file = (name: string, size: number, type = '') => ({ name, size, type });

describe('PO document frontend validation', () => {
    it('accepts PDFs with a PDF, missing or generic browser MIME', () => {
        expect(validatePOUpload(file('purchase.PDF', 1024, 'application/pdf'))).toBeNull();
        expect(validatePOUpload(file('order.pdf', 1024, ''))).toBeNull();
        expect(validatePOUpload(file('order.pdf', MAX_PO_UPLOAD_BYTES, 'application/octet-stream'))).toBeNull();
    });
    it('accepts Word and Excel and rejects mismatched Office MIME types', () => {
        expect(validatePOUpload(file('order.docx', 2048))).toBeNull();
        expect(validatePOUpload(file('order.xlsx', 2048))).toBeNull();
        expect(
            validatePOUpload(
                file('order.xlsx', 2048, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
            ),
        ).toBeNull();
        expect(validatePOUpload(file('order.docx', 2048, 'image/png'))).toBe('mismatch');
    });
    it('rejects missing, multiple, unsupported, empty, oversized and mismatched files', () => {
        expect(validatePOUpload(null)).toBe('missing');
        expect(validatePOUpload(file('order.doc', 2048))).toBe('unsupported');
        expect(validatePOUpload(file('order.txt', 2048))).toBe('unsupported');
        expect(validatePOUpload(file('order.csv', 2048))).toBe('unsupported');
        expect(validatePOUpload(file('order.pdf', 2048, 'application/zip'))).toBe('mismatch');
        expect(validatePOUpload(file('order.xls', 2048))).toBe('unsupported');
        expect(validatePOUpload(file('invoice.png', 2048, 'image/png'))).toBe('unsupported');
        expect(validatePOUpload(file('order.pdf', 0))).toBe('empty');
        expect(validatePOUpload(file('order.pdf', MAX_PO_UPLOAD_BYTES + 1))).toBe('tooLarge');
        expect(validatePOUpload(file('order.pdf', 2048, 'image/png'))).toBe('mismatch');
    });
});
