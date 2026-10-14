import { requestPOApi } from './client';
import { contactOptionsSchema, contactReceiptSchema, type ContactFormValues } from './contracts/contact';

export function getContactOptions() {
    return requestPOApi({ method: 'GET', url: '/contact-form/options' }, contactOptionsSchema);
}
export function submitContactOrder(
    file: File,
    values: ContactFormValues,
    version: string,
    privacyVersion: string,
    key: string,
) {
    const data = new FormData();
    data.append('file', file);
    data.append('metadata', JSON.stringify({ ...values, country: 'IN', formVersion: version, privacyVersion }));
    return requestPOApi(
        { method: 'POST', url: '/contact-submissions', data, headers: { 'Idempotency-Key': key }, timeout: 120_000 },
        contactReceiptSchema,
    );
}
