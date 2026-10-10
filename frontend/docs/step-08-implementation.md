# Frontend Step 8 — Confirmed Purchase Order Detail

## Scope

Step 8 replaces the accepted-order detail placeholder at `/purchase-orders/:orderId` with the real **read-only** purchase order detail page. It builds on the Step 7 cumulative checkpoint and retains the existing application shell, HeroUI v3 configuration, shared `SectionCard` and semantic tokens.

### Implemented

- Loads `GET /api/v1/purchase-orders/{id}` using the existing typed `getOrder()` service, `orderDetailsSchema`, TanStack Query and `poQueryKeys.orders.detail(id)`.
- Validates the route ID (positive safe integer) before contacting the backend.
- Shows loading, invalid-ID and recoverable API-error states, with a working Try again action.
- Displays a summary with buyer avatar, PO reference, `ACCEPTED` status and the actual `acceptedAt` timestamp.
- Provides **View Source Request** linking to `/requests/{sourceRequestId}` and **Open Original File** linking to `/api/v1/requests/{sourceRequestId}/document`. The backend opens PDFs inline and downloads DOCX/XLSX as attachments; this page does not pretend to render Word/Excel inline.
- Organizes all 22 accepted PO header fields in independent `SectionCard` sections: general information, parties, billing/shipping, totals, and delivery/terms.
- Displays all 10 line-item fields in a read-only HeroUI v3 compound Table. Product details combine code, HSN and pack metadata without adding excessive columns. Quantity and UOM are separate visible values.
- Preserves up to four meaningful decimal places for unit prices, the decimal precision for quantities and the backend's tax-rate percentage-point convention. Missing amounts and fields remain `—`, not invented values.
- Shows only actual acceptance information and a link to its source Request, not a fabricated event timeline.
- Uses the previously agreed separate header/body padding and full-width dividers. The order-items Card body intentionally has zero padding to allow the HeroUI table to meet card edges.
- Responsive cards: a two-column details/totals layout on larger screens, stacking the rail and field grids on narrower screens.

### Source files

- `src/ui/features/purchase-orders/pages/purchase-order-detail-page.tsx` — route page and loading/error handling
- `src/ui/features/purchase-orders/order-detail-queries.ts` — TanStack Query hook
- `src/ui/features/purchase-orders/order-detail-format.ts` — quantity, tax and precise unit-price display
- `src/ui/features/purchase-orders/components/order-detail-overview.tsx` — confirmed-order summary and source actions
- `src/ui/features/purchase-orders/components/order-detail-sections.tsx` — composable read-only section cards
- `src/ui/features/purchase-orders/components/order-items-table.tsx` — HeroUI table
- `src/ui/features/purchase-orders/order-detail.css` — scoped responsive styles
- `public/locales/en/common.json` — translations

### Deliberate exclusions

- No Purchase Order editing or re-acceptance.
- No Purchase Order export or `Download PO` action; the backend export feature was deferred.
- No fabricated Gmail source chip; the detail response does not supply source type.
- No timeline events with invented times; the response provides only acceptance and record timestamps.
- No new backend endpoints, tables, dependencies or global theme changes.

## Response fields

`orderDetailsSchema` provides `id`, `sourceRequestId`, `po`, `acceptedAt`, `createdAt`, and `updatedAt`. The nested `po` is the existing fixed 32-field structure. The page uses only server data and already existing source-document routes.
