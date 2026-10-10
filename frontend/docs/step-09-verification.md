# Step 9 — Verification Checklist

## Local Windows commands

From `D:\Projects\pocs\po-automation\frontend`, with Node 24.21+ and the project's pnpm installed:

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

## Real-backend checks (not executed by this checkpoint)

1. Start FastAPI with MySQL and configure `VITE_API_BASE_URL=http://127.0.0.1:8000/api/v1` in `frontend/env/.env`.
2. Use a test backend job in `FAILED` state. Open `/processing-issues`, confirm real stage/error/source ID and attempt count.
3. Open **Details**; check all attempts and provider diagnostic fields against `GET /api/v1/processing/jobs/{id}`.
4. Select the **Failed** filter, then **Retry Scheduled**, then **All issues**. Confirm only supported statuses and correct pagination.
5. Click **Retry** on a failed job. Verify the backend returns `PENDING`, the UI says retry scheduled and the job leaves the failed list. Do **not** mistake a scheduled retry for a successful extraction.
6. Confirm a `RETRY_WAIT` job has **no** manual Retry action; it is waiting for automatic handling.
7. Simulate a 409/503 retry response. Verify the UI preserves the error and does not display a false success.
8. Verify empty and offline states, navigation to/from other screens, table horizontal scrolling at narrow widths and modal keyboard dismissal.

## Known verification limits

- Full TypeScript typecheck, Oxlint, Prettier, Vitest and Vite build require the project dependencies and supported Node version.
- Real MySQL/Gmail/AI/backend integration requires a running FastAPI server and suitable test data.
- A browser screenshot review needs an executable frontend build and browser runtime.
