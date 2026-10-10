# Frontend Step 7 — Purchase Orders Listing

## Scope

Step 7 replaces the Purchase Orders listing placeholder with a real, read-only HeroUI v3 compound Table backed by `GET /api/v1/purchase-orders`.

- Displays company avatar/name, PO reference, supplier, PO date, acceptance timestamp, and currency-aware total.
- Implements server-side search for buyer, supplier, and PO number, with a 350 ms debounce. Search and page are reflected in the URL.
- Implements server-side pagination using the API's `page`, `pageSize`, `total`, and `totalPages` fields. Invalid bookmarked pages are clamped after loading.
- Links both buyer identity and a View action to `/purchase-orders/{id}` using the real backend order ID.
- Includes loading, no-orders, no-search-results, and recoverable API-error states.
- Preserves existing semantic CSS, app shell, HeroUI setup, Request Review, and Request Acceptance workflows.

## Source files

- `src/ui/features/purchase-orders/pages/purchase-orders-page.tsx` — page and URL search state
- `src/ui/features/purchase-orders/components/orders-table.tsx` — HeroUI v3 Table
- `src/ui/features/purchase-orders/components/orders-toolbar.tsx` — search input
- `src/ui/features/purchase-orders/orders-filters.ts` — URL filter/pagination helpers
- `src/ui/features/purchase-orders/orders-list-queries.ts` — TanStack Query integration
- `src/ui/features/purchase-orders/orders-format.ts` — date and amount formatting
- `src/ui/features/purchase-orders/orders.css` — scoped table styling
- `public/locales/en/common.json` — listing translations

## Backend contract

`GET /api/v1/purchase-orders?page=1&pageSize=20&search=...`

The backend supports only `page`, `pageSize`, and `search`. It returns `items`, `page`, `pageSize`, `total`, `totalPages`. Each `OrderSummary` includes `id`, `sourceRequestId`, `poNumber`, `poDate`, `buyerName`, `supplierName`, `grandTotal`, `currency`, `acceptedAt`, and `itemCount`.

No unsupported status/source filters, server ordering controls, exports, or bulk actions are present. Source/Gmail information is not available in `OrderSummary`, so it is not invented.

## Scope boundary

The `/purchase-orders/:orderId` detail screen deliberately remains a placeholder until Step 8. No export or Purchase Order modification controls have been introduced.
