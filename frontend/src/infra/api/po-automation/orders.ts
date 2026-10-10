import { requestPOApi } from './client';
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
