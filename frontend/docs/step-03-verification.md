# Step 3 — Verification and Known Limitations

## Verified in the packaging environment

- TypeScript/TSX **syntactic transpilation**: passed (76 source and test files; TypeScript global compiler, not full project typecheck).
- Internal import resolution: passed (260 import declarations).
- Translation references: passed (76 statically referenced keys).
- CSS parsing: passed (5 stylesheets).
- Filter, pagination, and display-format **offline smoke checks**: passed (13 focused assertions executed against transpiled functions).
- HeroUI v3 Table structure reviewed against the official compound Table API documentation.
- Archive file consistency and ZIP integrity: verified during packaging.

## Not executable in this environment

The container provides Node 22.16.0, whereas `.nvmrc` and `package.json` require Node 24.21.0. There is no local frontend `node_modules`, no installed pnpm binary, and registry DNS is inaccessible. Therefore the following **were not run here**:

- `pnpm typecheck` (full TypeScript project checking)
- `pnpm lint` (Oxlint)
- `pnpm format:check` (Prettier)
- `pnpm test:run` (Vitest + React Testing Library)
- `pnpm build` (Vite build)
- Browser-based responsive and visual QA
- Live FastAPI/MySQL integration

Source-level parsing does not replace those checks. The new Vitest tests are included, but require your local environment to execute.

## Windows validation commands

```powershell
cd D:\Projects\pocs\po-automation\frontend
pnpm install --frozen-lockfile
pnpm format
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test:run
pnpm build
pnpm dev
```

The `pnpm format` command writes Prettier formatting, because Prettier was unavailable during packaging; review the diff before committing if your local repository has changes beyond this step.

## Manual QA

1. Start the FastAPI backend and navigate to `/requests` in the frontend.
2. With an empty database, verify the empty state and zero summary counts. With the backend stopped, verify the error state and Try Again button.
3. Insert or process identified PO Requests through the backend. Verify table identities, Gmail/upload icons, dates, currency, statuses, and Request links.
4. Change the search, source and status filters. Verify they change the URL and reset pagination to page one.
5. With more than 20 Requests, verify next/previous pages use server-provided pagination totals; test bookmark `/requests?page=999` and confirm it clamps to a valid page.
6. Confirm the summary counts match backend totals under the current search/source scope and refresh as documents finish processing.
7. Inspect narrow screens: the summary becomes two columns and the HeroUI table scrolls horizontally without overflowing the overall application shell.

**Step 3 boundary:** The Request detail route is still a placeholder until Step 5. Upload, Retry, Gmail Sync and PO export controls are intentionally not included in this checkpoint.
