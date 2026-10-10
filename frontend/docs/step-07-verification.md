# Frontend Step 7 — Verification

## Local automated checks

From `D:\Projects\pocs\po-automation\frontend` with Node.js 24.21+ and installed dependencies:

```powershell
pnpm install --frozen-lockfile
pnpm format
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test:run
pnpm build
```

If any checks fail, fix the actual error and rerun the entire suite. The supplied ZIP does not contain `node_modules` or local secrets.

## Manual checks against FastAPI

1. Ensure `VITE_API_BASE_URL=http://127.0.0.1:8000/api/v1` in `frontend/env/.env` and that the backend CORS allows the frontend origin.
2. Start the backend and frontend, open `/purchase-orders` with a new database. Verify the no-orders state.
3. Review and accept one or more Requests through the existing workflow.
4. Return to `/purchase-orders` and verify the real buyer, supplier, PO number, dates, amount and currency.
5. Search by a buyer, supplier or PO number; verify result totals, query parameters and the URL.
6. Open an order using either its buyer name or View action and confirm the route includes the real order ID (Step 8 still renders a placeholder).
7. With more than 20 orders, verify pagination, total counts, Back/Forward navigation and an out-of-range bookmarked page.
8. Stop the backend, reopen or reload the page and verify the recoverable error state with Try again.
9. Inspect narrow and standard desktop widths for horizontal page overflow. The table may scroll within its container.

## What Step 7 tests cover

- Safe URL parsing and page-reset behavior
- Formatting of null/large/currency-aware amounts and date-only versus timestamp values
- Actual server-backed table cells and correct detail links
- Search debounce with URL synchronization
- API pagination and out-of-range page correction
- Loading, empty, no-match and API-error states

## External integration limitations

A passing mocked API test does not establish live FastAPI integration. Verify real API connectivity, rendering, and HeroUI interaction locally before approving Step 7.
