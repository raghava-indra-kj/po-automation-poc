# Frontend Step 8 — Verification

## Automated local checks

From `D:\Projects\pocs\po-automation\frontend` (Node.js 24.21+, pnpm and dependencies installed):

```powershell
pnpm install --frozen-lockfile
pnpm format
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test:run
pnpm build
pnpm dev
```

If a command fails, fix the actual error and rerun. The ZIP does not include `node_modules`, uploaded documents or `.env` credentials.

### New tests

- `order-detail-page.test.tsx`: real order ID, all card sections, item table and full PO data; server-driven source Request and original file links; absence of editing/export/fake timeline; null-valued fields; invalid IDs; loading, retryable API failures.
- `order-detail-format.test.ts`: quantity formatting, decimal precision, nullable amounts and percentage-point tax formatting.
- `app-routes.test.tsx`: existing route coverage remains deterministic because `getOrder` is mocked.

## Live FastAPI manual verification

1. Configure `frontend/env/.env` with `VITE_API_BASE_URL=http://127.0.0.1:8000/api/v1`; ensure FastAPI CORS permits the frontend origin.
2. Start the Python backend and React frontend. Review and accept a Request with meaningful values and at least two line items.
3. From `/purchase-orders`, open the accepted PO. Verify its URL uses the **actual** order ID returned by the backend.
4. Verify PO fields (including nullable fields), buyer/supplier names/addresses/GSTIN, billing/shipping, all line items, totals, terms and acceptance metadata against the API response.
5. Confirm the HeroUI items table is read-only. Check long product descriptions and multi-line addresses.
6. Click View Source Request: it must navigate to `/requests/{sourceRequestId}` and show the accepted read-only Request.
7. Click Open Original File: a PDF should open inline in a browser tab, whereas Word/Excel may download according to the backend response. No Google Drive viewer is involved.
8. Reload a valid bookmarked order and test invalid IDs such as `/purchase-orders/0` and `/purchase-orders/abc`.
9. Stop the backend, reload the detail URL, then restart it and click Try again.
10. Check large desktop (1440px/1280px), mid-size (1024px), and narrow widths. The order-items table may scroll **inside its own container**; the overall page should not horizontally overflow.
11. Verify no `Download PO`, fictitious source badge or fictitious event-timeline timestamps appear.

## Environment limitations during packaging

In the packaging container, Node.js is 22.16.0 and there is no installed frontend dependency set or working pnpm. Corepack and npm package fetching fail with `EAI_AGAIN registry.npmjs.org`, so the complete pnpm TypeScript check, Oxlint, Prettier, Vitest, build and browser runtime could not be executed. Offline TypeScript parsing/transpilation, internal-import checks, translation checks, CSS parsing, and isolated formatter checks were run. These do not replace full project checks or live backend integration.
