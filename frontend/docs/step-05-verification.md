# Step 5 — Verification Procedure

## Windows commands

From `D:\Projects\pocs\po-automation\frontend` using Node.js 24.21+:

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

Run the backend separately and ensure `frontend/env/.env` points `VITE_API_BASE_URL` at `http://127.0.0.1:8000/api/v1`. This repository does not include the Python backend. **Do not paste credentials into frontend environment files.**

## Manual checks with real backend

1. Open `/requests` and choose a real `PENDING_REVIEW` Request with a PDF attachment.
2. Confirm the PDF renders on the left; verify all extracted fields and line items on the right.
3. Change a single field and verify Save Changes is enabled and an unsaved indicator is shown.
4. Try the Back link and browser Back; verify the leave-without-saving dialog. Try reload and verify the browser-native warning.
5. Keep editing, save and confirm the change persists after reload and that extraction warnings refresh.
6. Edit one line item and save; check that **all** line items remain present and the changed values persist.
7. Add and remove an item. Save and verify list replacement and that no item is accidentally lost.
8. Test a nonnumeric quantity; it should be flagged without sending an invalid PATCH.
9. Open a Request with DOCX/XLSX source and confirm download-only behavior rather than an empty iframe.
10. Open an `ACCEPTED`, `REJECTED`, `PROCESSING` or `FAILED` Request; confirm editing and Save Changes are unavailable.
11. Check layouts on desktop and narrow viewports and verify document/editor scrolling.
12. Verify the browser console reports no React, React Router, HeroUI or malformed-response errors.

## Automated coverage added in Step 5

- Immutable draft and dirty-state detection.
- Diff-based header PATCH and complete line-item replacement.
- Invalid numeric input validation and new-line defaults.
- Full-screen PDF workspace, backend warning presentation, Save enablement.
- Save success and dirty-state reset.
- In-app unsaved-navigation confirmation.
- DOCX download fallback and read-only accepted Requests.

## Known environment limitations at packaging time

The execution container provides Node.js 22 with global TypeScript 5.8 but **no pnpm, no installed frontend dependencies, and no working npm registry DNS**. Consequently the official Node 24 `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test:run` and `pnpm build` commands cannot be executed here. Offline TypeScript parsing, import checks, translation checks, CSS grammar checks and pure-helper smoke checks are performed instead. No live FastAPI/AI/Gmail integration was performed.

Do not treat these offline checks as replacements for the official local commands above.
