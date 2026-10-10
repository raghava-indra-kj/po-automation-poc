# Frontend Step 10 — Verification Checklist

## Local commands

Run from `D:\Projects\pocs\po-automation\frontend` with the project's Node >=24.21 and pnpm installed:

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

## Functional integration checks (requires configured running FastAPI)

1. With Gmail configuration absent in `backend/env/.env`, verify the status indicator says Gmail unavailable rather than connected, and Requests remains usable.
2. Configure Google OAuth and its backend encryption key (never in `frontend/env/.env`). Ensure backend listens at `127.0.0.1:8000` and the matching Google authorized redirect URI is `http://127.0.0.1:8000/api/v1/gmail/callback`.
3. On Requests, open Gmail management from the sidebar and choose Connect Gmail. Google authorization should open in a new tab. Complete authorization, observe the backend's JSON confirmation in that tab, close it, and return to the frontend. The connection indicator should refresh; Check status is also available.
4. Click Sync Gmail. Inspect new-message discovery counts and the `GET /gmail/status` latest run summary. Confirm the UI does not claim extraction is finished. After backend jobs complete, recognized POs should appear in Requests as usual.
5. Run a second sync. Inspect deduplication behavior: only newly discovered Gmail messages are counted as new.
6. Simulate a partial run or a temporary API failure and check distinct partial/error UI, without a fake success badge.
7. Disconnect: verify confirmation explicitly says imported data remains; cancel once, then confirm. Reopening the dialog should show disconnected status and allow reconnecting. Confirm existing Requests are still visible.
8. Check narrow viewport layout and focus navigation. Gmail management must remain reachable from the mobile menu and top bar.

## Not verified in the build environment

The current build container lacks Node 24 and pnpm/project dependencies, and npm registry lookups fail. TypeScript/JSX syntax, source imports, localization keys, CSS grammar, and offline Gmail state logic were checked. Full TypeScript diagnostics, Oxlint, Prettier, Vitest, Vite production build, browser visual rendering, and live Gmail/FastAPI interaction were **not** observed and must be checked locally.
