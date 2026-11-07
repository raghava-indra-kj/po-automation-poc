import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ProductInput } from '@/infra/api/po-automation/contracts/products';
import {
    createProduct,
    saveProductWithImage,
    deleteProduct,
    getProduct,
    listProducts,
    updateProduct,
} from '@/infra/api/po-automation/products';
import { poQueryKeys } from '@/ui/query/po-query-keys';
import {
    newUnitConversionDraft,
    productDraftFromDetails,
    validateProductDraft,
    type ProductFormErrorKey,
} from './product-form';
import { PRODUCTS_PAGE_SIZE, type ProductListFilters } from './products-filters';

/** Server-side search and pagination over the product master. */
export function useProductsList(filters: ProductListFilters) {
    const query = {
        page: filters.page,
        pageSize: PRODUCTS_PAGE_SIZE,
        ...(filters.search ? { search: filters.search } : {}),
    };
    return useQuery({ queryKey: poQueryKeys.products.list(query), queryFn: () => listProducts(query) });
}

/** Loads a product with its discount slabs only while it is being edited. */
export function useProduct(productId: number | null) {
    return useQuery({
        queryKey: poQueryKeys.products.detail(productId ?? 0),
        queryFn: () => getProduct(productId!),
        enabled: productId !== null,
    });
}

/** Creates a product when no id is given, otherwise replaces the existing product and its slabs. */
export function useSaveProduct() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({
            id,
            product,
            image,
            removeImage,
        }: {
            id: number | null;
            product: ProductInput;
            image?: File | null;
            removeImage?: boolean;
        }) =>
            image || removeImage
                ? saveProductWithImage(id, product, image ?? null, Boolean(removeImage))
                : id === null
                  ? createProduct(product)
                  : updateProduct(id, product),
        onSuccess: async (saved) => {
            queryClient.setQueryData(poQueryKeys.products.detail(saved.id), saved);
            await queryClient.invalidateQueries({ queryKey: poQueryKeys.products.all });
        },
    });
}

export function useDeleteProduct() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: deleteProduct,
        onSuccess: async (_result, productId) => {
            queryClient.removeQueries({ queryKey: poQueryKeys.products.detail(productId) });
            await queryClient.invalidateQueries({ queryKey: poQueryKeys.products.all });
        },
    });
}

/** The rule could not be added because the product itself or the entered factor is not valid. */
export class ConversionRuleError extends Error {
    readonly key: ProductFormErrorKey;

    constructor(key: ProductFormErrorKey) {
        super(key);
        this.key = key;
    }
}

/**
 * Adds one alternate-unit rule to a product, keeping everything else on it as it is.
 * Waiting requests are re-checked by the server, so the line can then be converted.
 */
export function useAddConversionRule() {
    const queryClient = useQueryClient();
    return useMutation({
        retry: false,
        mutationFn: async ({
            productId,
            alternateUnit,
            factor,
        }: {
            productId: number;
            alternateUnit: string;
            factor: string;
        }) => {
            const draft = productDraftFromDetails(await getProduct(productId));
            draft.unitConversions = [...draft.unitConversions, { ...newUnitConversionDraft(), alternateUnit, factor }];
            const { errors, input } = validateProductDraft(draft);
            if (!input) {
                const own = Object.entries(errors).find(([path]) => path.startsWith('unitConversions.'));
                throw new ConversionRuleError(own?.[1] ?? 'products.form.conversions.invalidFactor');
            }
            return updateProduct(productId, input);
        },
        onSuccess: async (saved) => {
            queryClient.setQueryData(poQueryKeys.products.detail(saved.id), saved);
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: poQueryKeys.products.all }),
                queryClient.invalidateQueries({ queryKey: poQueryKeys.requests.all }),
            ]);
        },
    });
}
