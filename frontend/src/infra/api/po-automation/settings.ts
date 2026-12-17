import { z } from 'zod';
import { requestPOApi } from './client';

export const modelChoiceSchema = z.enum(['luna', 'terra', 'sol']);
export const modelSettingsSchema = z.strictObject({
    selected: modelChoiceSchema,
    models: z.array(z.strictObject({ key: modelChoiceSchema, name: z.string() })),
    canTest: z.boolean(),
});
export type ModelChoice = z.infer<typeof modelChoiceSchema>;
export type ModelSettings = z.infer<typeof modelSettingsSchema>;

export function getModelSettings() {
    return requestPOApi({ method: 'GET', url: '/settings/ai-model' }, modelSettingsSchema);
}

export function testModel(choice: ModelChoice) {
    return requestPOApi(
        { method: 'POST', url: '/settings/ai-model/test', data: { selected: choice }, timeout: 210_000 },
        z.strictObject({ ok: z.literal(true) }),
    );
}

export function saveModel(choice: ModelChoice) {
    return requestPOApi(
        { method: 'PUT', url: '/settings/ai-model', data: { selected: choice }, timeout: 210_000 },
        modelSettingsSchema,
    );
}
