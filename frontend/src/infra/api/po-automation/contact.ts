import { requestPOApi } from './client';
import { contactConfigSchema, contactReceiptSchema, type ContactFormValues } from './contracts/contact';

export function getContactConfig() {
    return requestPOApi({ method: 'GET', url: '/contact-form/config' }, contactConfigSchema);
}
export function submitContactOrder(file: File, values: ContactFormValues, key: string) {
    const data = new FormData();
    data.append('file', file);
    data.append('metadata', JSON.stringify(values));
    return requestPOApi(
        { method: 'POST', url: '/contact-submissions', data, headers: { 'Idempotency-Key': key }, timeout: 120_000 },
        contactReceiptSchema,
    );
}
