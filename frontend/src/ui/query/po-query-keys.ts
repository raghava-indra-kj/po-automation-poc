import type { DuplicateCheckBody, RequestsQuery } from '@/infra/api/po-automation/contracts/requests';
import type { OrdersQuery } from '@/infra/api/po-automation/contracts/orders';
import type { ProcessingQuery } from '@/infra/api/po-automation/contracts/processing';
import type { ProductsQuery } from '@/infra/api/po-automation/contracts/products';
import type { CustomersQuery } from '@/infra/api/po-automation/contracts/customers';
import type { CustomerScope } from '@/infra/api/po-automation/customers';

/** Central query identities; feature hooks may be added when their screens are implemented. */
export const poQueryKeys = {
    settings: { aiModel: ['settings', 'ai-model'] as const },
    customers: {
        all: ['customers'] as const,
        lookup: (scope: CustomerScope, search: string) => ['customers', scope, search] as const,
    },
    requests: {
        all: ['requests'] as const,
        lists: ['requests', 'list'] as const,
        list: (params: RequestsQuery = {}) => ['requests', 'list', params] as const,
        detail: (id: string | number) => ['requests', 'detail', id] as const,
        duplicateCheck: (id: string | number, identity: DuplicateCheckBody) =>
            ['requests', 'duplicate-check', id, identity] as const,
    },
    orders: {
        all: ['purchase-orders'] as const,
        lists: ['purchase-orders', 'list'] as const,
        list: (params: OrdersQuery = {}) => ['purchase-orders', 'list', params] as const,
        detail: (id: number) => ['purchase-orders', 'detail', id] as const,
        deliveryPlan: (id: number) => ['purchase-orders', 'delivery-plan', id] as const,
    },
    documents: { all: ['documents'] as const, status: (id: number) => ['documents', 'status', id] as const },
    processing: {
        all: ['processing'] as const,
        issues: (params: ProcessingQuery = {}) => ['processing', 'issues', params] as const,
        job: (id: number) => ['processing', 'job', id] as const,
    },
    customerMaster: {
        all: ['customer-master'] as const,
        list: (params: CustomersQuery = {}) => ['customer-master', 'list', params] as const,
        detail: (id: number) => ['customer-master', 'detail', id] as const,
    },
    products: {
        all: ['products'] as const,
        list: (params: ProductsQuery = {}) => ['products', 'list', params] as const,
        detail: (id: number) => ['products', 'detail', id] as const,
    },
    mail: { status: ['mail', 'status'] as const },
} as const;
