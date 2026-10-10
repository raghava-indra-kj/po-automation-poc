# Step 3 — Requests Listing

This is the cumulative Step 1–3 frontend, based on the existing React/HeroUI v3 scaffold. The Requests page now uses the real `GET /api/v1/requests` contract. No mock request records are rendered in the application.

## Scope

- HeroUI v3 compound Table (`Table.ScrollContainer`, `Table.Content`, `Table.Header`, `Table.Body`, `Table.Footer`).
- Identity: buyer initials/name and PO number, falling back to original filename or internal request identifier when data is incomplete.
- Gmail and manual-upload icons, received date/time formatted in the browser timezone, status chips, and amounts formatted with the source currency (no inferred currency when absent).
- Real compact status counts (`All`, `PENDING_REVIEW`, `PROCESSING`, `FAILED`) obtained from filtered paginated API totals, not the visible rows alone.
- Supported `search`, `status`, and `source` parameters, stored in the URL; page reset on filter changes; search debounced by 350 ms.
- Server-side pagination using `page`, `pageSize: 20` and the API's `total` and `totalPages` values. Out-of-range bookmarked pages are clamped.
- Loading, no-data, no-match, and request-error feedback with manual retry.
- Request identity and contextual Review/View links navigate to `/requests/{id}`. The target page remains the Step 1 placeholder until Step 5.
- Automatic refresh of the current page and lightweight status totals every 20 seconds while the Requests page is mounted; background processing can update the view without inventing progress percentages.

## Backend contract

The backend is authoritative. The existing Step 2 service sends one GET to `/requests` with only the supported query parameters and validates the response using `requestListSchema`.

A typical query is:

```http
GET /api/v1/requests?page=1&pageSize=20&status=PENDING_REVIEW&source=GMAIL&search=hair
```

Only PO-classified source documents become Requests on the backend. The listing does not display unrelated emails, non-PO documents, or unidentified files.

## Design constraints preserved

The Step 1 app shell, existing semantic tokens, shared Step 2 components, API client, query client, routes, and dependency lockfile remain unchanged except for the existing shell routing test harness, which now provides a query client and stubs list requests. No sorting, date filters, bulk controls, fake user profile, charts, or fictional production records were added.

The standalone Request Review screen, document upload, processing retry, PO listing, and Gmail controls belong to subsequent steps.

## Code locations

- `src/ui/features/requests/pages/requests-page.tsx`
- `src/ui/features/requests/components/requests-table.tsx`
- `src/ui/features/requests/components/requests-toolbar.tsx`
- `src/ui/features/requests/components/request-status-summary.tsx`
- `src/ui/features/requests/requests-filters.ts`
- `src/ui/features/requests/requests-format.ts`
- `src/ui/features/requests/requests-list-queries.ts`
- `src/ui/features/requests/requests.css`
- `public/locales/en/common.json`

## Expected integration environment

Set the API base URL in `frontend/env/.env`:

```dotenv
VITE_API_BASE_URL=http://127.0.0.1:8000/api/v1
```

The running backend must permit the Vite development origin in CORS. Never put AI or Gmail client secrets into the frontend environment.
