import { requestPOApi } from './client';
import { resetCommandSchema, resetResponseSchema } from './contracts/demo';

export function resetDemo() {
    return requestPOApi(
        { method: 'POST', url: '/demo/reset', data: resetCommandSchema.parse({ scope: 'all', confirmation: 'RESET' }) },
        resetResponseSchema,
    );
}
