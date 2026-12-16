import { z } from 'zod';
import { requestPOApi } from './client';
import {
    productDetailsSchema,
    productInputSchema,
    productListSchema,
    productsQuerySchema,
    type ProductInput,
    type ProductsQuery,
} from './contracts/products';

export function listProducts(query: ProductsQuery = {}) {
    return requestPOApi(
        { method: 'GET', url: '/products', params: productsQuerySchema.parse(query) },
        productListSchema,
    );
}

export function getProduct(productId: number) {
    return requestPOApi({ method: 'GET', url: `/products/${productId}` }, productDetailsSchema);
}

export function importProducts(file: File) {
    const data = new FormData();
    data.append('file', file);
    return requestPOApi(
        { method: 'POST', url: '/products/import', data, timeout: 60000 },
        z.strictObject({ imported: z.number().int().positive() }),
    );
}

export function createProduct(product: ProductInput) {
    return requestPOApi(
        { method: 'POST', url: '/products', data: productInputSchema.parse(product) },
        productDetailsSchema,
    );
}

export function updateProduct(productId: number, product: ProductInput) {
    return requestPOApi(
        { method: 'PUT', url: `/products/${productId}`, data: productInputSchema.parse(product) },
        productDetailsSchema,
    );
}

/** The backend answers 204 No Content; there is no body to validate. */
export async function deleteProduct(productId: number): Promise<void> {
    await requestPOApi({ method: 'DELETE', url: `/products/${productId}` }, z.unknown());
}

export function saveProductWithImage(
    id: number | null,
    product: ProductInput,
    image: File | null,
    removeImage: boolean,
) {
    const data = new FormData();
    data.append('body', JSON.stringify(productInputSchema.parse(product)));
    if (image) data.append('image', image);
    data.append('remove_image', String(removeImage));
    return requestPOApi(
        {
            method: id === null ? 'POST' : 'PUT',
            url: id === null ? '/products/with-image' : `/products/${id}/with-image`,
            data,
        },
        productDetailsSchema,
    );
}
