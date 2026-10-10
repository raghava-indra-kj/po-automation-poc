# Step 4 — Verification Guide

## Local checks (Node.js 24.21+ and pnpm required)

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

Ensure `frontend/env/.env` contains `VITE_API_BASE_URL=http://127.0.0.1:8000/api/v1` and that FastAPI CORS permits the actual Vite origin.

## Manual integration checklist (requires running backend + AI credentials)

1. Open `/requests`, click **Upload PO** and verify the modal, file chooser and drag/drop selection.
2. Try `.doc`, `.xls`, `.png`, empty and oversized files. Verify immediate, accessible validation messages and zero POST requests.
3. Upload a valid PDF, DOCX and XLSX separately. Verify one POST per click and an immediate 202 upload response.
4. Keep the modal open: observe identification, then extraction, followed by **Review Request** only when extraction succeeds and the API reports a real Request ID.
5. Upload a non-PO document. Verify it displays **Not a purchase order**, offers no review link, and creates no visible Request.
6. Simulate an identification error and an extraction error; verify distinct processing-error outcomes and retained attempts in backend diagnostics.
7. Simulate a failed status fetch after successful upload. Verify **Try again** does not re-upload the source file.
8. Close the modal while processing. Verify the backend continues, Requests refresh, and reopening resumes tracking.
9. Open **Review Request** after success and verify navigation to the actual `/requests/:requestId` route. Full editing is Step 5.
10. Verify desktop and narrow-screen modal scrolling, HeroUI focus containment and keyboard dismissal when not uploading.

## Verification limitations

If running without a configured AI provider, an uploaded document can be queued but does not complete identification. Do not simulate a successful AI result in production code. No live backend requests were made while preparing this ZIP.
