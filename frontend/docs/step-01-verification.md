# Step 1 Verification and Local Acceptance

## Checked in the generation environment

- 39 TypeScript and TSX source files parsed successfully with the installed TypeScript parser (syntax-only check).
- All relative and alias-based imports resolve to files in the package.
- Every UI translation key used by `t('...')` exists in `public/locales/en/common.json`.
- The starter `package.json`, `pnpm-lock.yaml`, `semantics.css`, `primitives.css`, `globals.css`, Vite config and API client are unchanged.
- The shell CSS was inspected at 1440 px, 900 px, and 390 px widths using a standalone HTML mirror in Chromium. There was no horizontal overflow; the mobile sidebar was hidden when closed. This is a CSS inspection, **not** a complete live React application test.
- No new dependency, backend API call, or database change was introduced.

## Not verified here

This container has Node.js 22 only, while this project requires Node.js >=24.21 and <25. Its npm registry connection is unavailable, so pnpm dependencies could not be installed. Thus the actual TypeScript project build, Oxlint, Prettier, and Vitest runs **have not been executed here**. Do not treat syntax parsing as a substitute for those checks.

## Run locally on Windows

Extract the ZIP at `D:\Projects\pocs\po-automation` (so the archive's `frontend/` folder replaces the frontend source). Preserve your existing `frontend/env/.env` if present.

```powershell
cd D:\Projects\pocs\po-automation\frontend
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test:run
pnpm build
pnpm dev
```

If Prettier reports formatting-only differences, run `pnpm format` and repeat the checks. Do not format or modify unrelated backend code.

## Manual route check

- `/` redirects to `/requests`.
- `/requests`, `/purchase-orders`, and `/processing-issues` use the common sidebar.
- `/purchase-orders/1` uses the common shell and includes Back to Purchase Orders.
- `/requests/1` opens the sidebar-free review shell and includes Back to Requests.
- Unknown routes show a proper not-found state.
- On narrow viewports the menu opens, closes with Escape and the backdrop, and closes on navigation.

All page bodies are intentionally temporary placeholders. Step 2 builds reusable UI primitives and API contracts; subsequent steps add functionality to the routes. No fake Gmail connection or user avatar appears in Step 1.
