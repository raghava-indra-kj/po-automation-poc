import { z } from 'zod';
import { requestPOApi } from './client';
import {
    customerDetailsSchema,
    customerInputSchema,
    customerListSchema,
    customersQuerySchema,
    type CustomerInput,
    type CustomersQuery,
} from './contracts/customers';

// The name-only customer lookup used by list filters lives in ./customers.ts.

export function listCustomerMaster(query: CustomersQuery = {}) {
    return requestPOApi(
        { method: 'GET', url: '/customer-master', params: customersQuerySchema.parse(query) },
        customerListSchema,
    );
}

export function getCustomer(customerId: number) {
    return requestPOApi({ method: 'GET', url: `/customer-master/${customerId}` }, customerDetailsSchema);
}

export function createCustomer(customer: CustomerInput) {
    return requestPOApi(
        { method: 'POST', url: '/customer-master', data: customerInputSchema.parse(customer) },
        customerDetailsSchema,
    );
}

export function updateCustomer(customerId: number, customer: CustomerInput) {
    return requestPOApi(
        { method: 'PUT', url: `/customer-master/${customerId}`, data: customerInputSchema.parse(customer) },
        customerDetailsSchema,
    );
}

/** The backend answers 204 No Content; there is no body to validate. */
export async function deleteCustomer(customerId: number): Promise<void> {
    await requestPOApi({ method: 'DELETE', url: `/customer-master/${customerId}` }, z.unknown());
}
