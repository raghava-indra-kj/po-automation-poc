import { requestPOApi } from './client';
import { z } from 'zod';
import { orderDetailsSchema, orderListSchema, ordersQuerySchema, type OrdersQuery } from './contracts/orders';

export function listOrders(query: OrdersQuery = {}) {
    return requestPOApi(
        { method: 'GET', url: '/purchase-orders', params: ordersQuerySchema.parse(query) },
        orderListSchema,
    );
}

export function getOrder(orderId: number) {
    return requestPOApi({ method: 'GET', url: `/purchase-orders/${orderId}` }, orderDetailsSchema);
}

const excelFileSchema = z
    .instanceof(Blob)
    .refine(
        (file) => file.size > 0 && file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );

export function exportOrderExcel(orderId: number, signal?: AbortSignal) {
    return requestPOApi(
        { method: 'GET', url: `/purchase-orders/${orderId}/export/excel`, responseType: 'blob', signal },
        excelFileSchema,
    );
}

export function exportAllOrdersExcel(signal?: AbortSignal) {
    return requestPOApi(
        { method: 'GET', url: '/purchase-orders/export/excel', responseType: 'blob', signal, timeout: 120_000 },
        excelFileSchema,
    );
}

export function allOrdersExcelFilename(date = new Date()) {
    return `Purchase-Orders-${date.toISOString().slice(0, 10)}.xlsx`;
}

export function orderExcelFilename(poNumber: string, orderId: number) {
    const reference = poNumber.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._-]+|[._-]+$/g, '');
    return `Purchase-Order-${reference || orderId}.xlsx`;
}
