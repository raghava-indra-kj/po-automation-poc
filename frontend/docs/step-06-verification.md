# Step 6 — Verification

## What was verified here

- TypeScript/TSX syntax parsed successfully using TypeScript's compiler API.
- Local TypeScript imports and static translation key references resolve.
- CSS stylesheets parse with PostCSS.
- The actual `review-decision.ts` helper was transpiled and executed in an isolated smoke check. Its seven assertions cover valid/incomplete POs, invalid item quantities, and rejection-reason limits.
- The Step 5 checkpoint was preserved; source-level changes are limited to the documented Step 6 files.
- The resulting cumulative ZIP can be extracted and its entries verified.

## Verification NOT completed in this environment

- `pnpm typecheck`
- `pnpm lint`
- `pnpm format:check`
- `pnpm test:run` (Vitest test cases were authored but not executed)
- `pnpm build`
- Browser visual inspection
- Live FastAPI integration / MySQL-backed Request decisions

This environment has Node.js 22, no pnpm, and no installed frontend packages; the project requires Node.js 24.21.x. These checks **must not** be marked passed without running them locally.

## Windows verification

From `D:\Projects\pocs\po-automation\frontend`, after applying the cumulative ZIP and preserving `env/.env`:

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

Run the Python backend and test a real `PENDING_REVIEW` Request in `/requests/{requestId}`:

1. Open a clean valid Request, accept and confirm, then verify navigation to `/purchase-orders/{purchaseOrderId}` and one newly created confirmed order. The detail page is intentionally a Step 8 placeholder.
2. Edit the PO number or item quantity; accept and verify the PATCH happens _before_ the POST and that the accepted PO contains the edited data.
3. Simulate failed PATCH and verify no acceptance occurs and the draft remains editable.
4. Remove a required field; Accept should highlight the issue and avoid calling the backend. Confirm the backend still enforces its own validation.
5. Reject without a reason; the button must not submit. Then submit a valid reason; the Request becomes `REJECTED` and read-only.
6. Edit an unsaved field, start rejection, and verify the unsaved warning. Cancel to preserve edits; on successful rejection the unsaved field must not be persisted.
7. Simulate rejection failure; confirm the reason and unsaved draft remain.
8. Repeat rapid acceptance/rejection clicks; ensure no duplicate requests are sent while a mutation is pending.
9. Verify an already accepted Request has a `View Purchase Order` link and no decision buttons; rejected Requests show their reason.
10. Verify ordinary navigation and browser reload still warn when edits are unsaved.
11. Inspect right footer at desktop/tablet/mobile widths to ensure buttons remain usable and no outer-card padding/divider regressions occur.

The full Request Review and backend interaction should be verified on the actual local stack before starting Step 7.
