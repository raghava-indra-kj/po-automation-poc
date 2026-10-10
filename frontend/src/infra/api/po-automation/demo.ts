import { requestPOApi } from './client';
import { resetCommandSchema, resetResponseSchema, type ResetScope } from './contracts/demo';

export function resetDemo(scope: ResetScope) {
    return requestPOApi(
        { method: 'POST', url: '/demo/reset', data: resetCommandSchema.parse({ scope, confirmation: 'RESET' }) },
        resetResponseSchema,
    );
}
