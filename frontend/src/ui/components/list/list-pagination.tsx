import { Pagination } from '@heroui/react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { getVisibleOrderPages } from '@/ui/features/purchase-orders/orders-filters';

export type ListPageInfo = { page: number; pageSize: number; total: number; totalPages: number };

export function ListPagination({
    data,
    kind,
    onPageChange,
}: {
    data: ListPageInfo;
    kind: 'orders' | 'requests' | 'processing' | 'products' | 'customers';
    onPageChange: (page: number) => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const { page, pageSize, total, totalPages } = data;
    const pages = Math.max(1, totalPages);
    const visible = getVisibleOrderPages(page, pages);
    return (
        <Pagination size="sm" className="po-list-pagination" aria-label={t('lists.pagination')}>
            <Pagination.Summary>
                {total === 0
                    ? t(
                          kind === 'orders'
                              ? 'orders.pagination.empty'
                              : kind === 'processing'
                                ? 'processing.pagination.empty'
                                : kind === 'products'
                                  ? 'products.pagination.empty'
                                  : kind === 'customers'
                                    ? 'customers.pagination.empty'
                                    : 'requests.pagination.empty',
                      )
                    : t(
                          kind === 'orders'
                              ? 'orders.pagination.range'
                              : kind === 'processing'
                                ? 'processing.pagination.range'
                                : kind === 'products'
                                  ? 'products.pagination.range'
                                  : kind === 'customers'
                                    ? 'customers.pagination.range'
                                    : 'requests.pagination.range',
                          {
                              first: (page - 1) * pageSize + 1,
                              last: Math.min(page * pageSize, total),
                              total,
                              count: total,
                          },
                      )}
            </Pagination.Summary>
            <Pagination.Content>
                <Pagination.Item>
                    <Pagination.Previous
                        isDisabled={page <= 1 || total === 0}
                        onPress={() => onPageChange(page - 1)}
                        aria-label={t('lists.previous')}
                    >
                        <Pagination.PreviousIcon />
                    </Pagination.Previous>
                </Pagination.Item>
                {visible[0] > 1 && (
                    <>
                        <Pagination.Item>
                            <Pagination.Link
                                onPress={() => onPageChange(1)}
                                aria-label={t('lists.page', { number: 1 })}
                            >
                                1
                            </Pagination.Link>
                        </Pagination.Item>
                        {visible[0] > 2 && (
                            <Pagination.Item>
                                <Pagination.Ellipsis />
                            </Pagination.Item>
                        )}
                    </>
                )}
                {visible.map((number) => (
                    <Pagination.Item key={number}>
                        <Pagination.Link
                            isActive={number === page}
                            aria-label={t('lists.page', { number })}
                            onPress={() => onPageChange(number)}
                        >
                            {number}
                        </Pagination.Link>
                    </Pagination.Item>
                ))}
                {visible[visible.length - 1] < pages && (
                    <>
                        {visible[visible.length - 1] < pages - 1 && (
                            <Pagination.Item>
                                <Pagination.Ellipsis />
                            </Pagination.Item>
                        )}
                        <Pagination.Item>
                            <Pagination.Link
                                onPress={() => onPageChange(pages)}
                                aria-label={t('lists.page', { number: pages })}
                            >
                                {pages}
                            </Pagination.Link>
                        </Pagination.Item>
                    </>
                )}
                <Pagination.Item>
                    <Pagination.Next
                        isDisabled={page >= pages || total === 0}
                        onPress={() => onPageChange(page + 1)}
                        aria-label={t('lists.next')}
                    >
                        <Pagination.NextIcon />
                    </Pagination.Next>
                </Pagination.Item>
            </Pagination.Content>
        </Pagination>
    );
}
