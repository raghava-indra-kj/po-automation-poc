# Frontend Step 11 — Verification

## Windows commands

From `D:\Projects\pocs\po-automation\frontend` after preserving your existing `env/.env`:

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

## Manual local workflow

1. Open the application. Use the small **Demo data** action under Gmail in the sidebar.
2. With **Gmail data only** selected, verify Reset is disabled without typing `RESET`, and that changing scope clears the typed text.
3. Test Gmail-only reset with test records: it should remove Gmail-originated Requests/POs and sync history while retaining manual-upload records and the Gmail connection.
4. Verify successful reset navigates to Requests and updates Requests, Orders, Processing Issues and Gmail status from the server.
5. Test **All demo data** only after backing up or confirming local test data is expendable. Confirm all business records are removed but Gmail remains connected.
6. Induce or wait for ongoing processing and verify the backend returns HTTP 409 with a clear 'wait' message, and no success counts.
7. If accessing the backend from a non-loopback address, verify the backend refuses reset with HTTP 403 and the UI explains local-only restrictions.
8. Verify a backend response with `fileCleanupFailures > 0` shows a cleanup warning; files may remain locally even though the database transaction committed.
9. Check modal focus, keyboard interaction, mobile sidebar entry, and both light/dark semantic themes.

## Caveats

- The local-only restriction is enforced by the FastAPI backend, not by frontend origin checks.
- The frontend does not delete emails, OAuth grants, storage folders, or files itself.
- No live Gmail, MySQL, or FastAPI calls were executed as part of this archived frontend checkpoint.
