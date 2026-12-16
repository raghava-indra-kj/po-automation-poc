import type { AxiosRequestConfig } from 'axios';
import type { z } from 'zod';
import { createApiClient } from '@/infra/api/api-client';
import { parseApiResponse } from '@/infra/api/parse-response';

const service = 'po-automation';

/** All routes are relative to the FastAPI v1 prefix, never an untrusted absolute URL. */
export const poApiBaseUrl = (import.meta.env.VITE_API_BASE_URL?.trim() || 'http://127.0.0.1:8000/api/v1').replace(
    /\/+$/,
    '',
);

const client = createApiClient({ service, baseURL: poApiBaseUrl });

/** Keeps wire-contract validation in one place without duplicating the existing Axios client. */
export async function requestPOApi<TSchema extends z.ZodType>(
    config: AxiosRequestConfig,
    schema: TSchema,
): Promise<z.output<TSchema>> {
    const data = await client.request<unknown>(config);
    return parseApiResponse(data, schema, service);
}

/** Used for browser navigation (OAuth) and later document-preview/download links. */
export function poApiUrl(path: `/${string}`): string {
    return `${poApiBaseUrl}${path}`;
}
