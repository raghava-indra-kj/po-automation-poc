# Step 4 — Document Upload and Automatic Processing Tracking

The Requests page now includes a HeroUI v3 modal opened by **Upload PO**. It is backed by the existing FastAPI endpoints:

- `POST /api/v1/requests/upload` — multipart form containing exactly one `file`. Returns HTTP 202 with `documentId` and the initial identification job.
- `GET /api/v1/documents/{documentId}/status` — reports identification, extraction, Request ID and failure details.

## Upload behavior

- Supports PDF, DOCX and XLSX. Frontend prechecks file extension, empty files, 20 MiB default maximum size, and clearly mismatched MIME types. Actual file integrity validation is owned by the backend.
- Uses `useMutation` without automatic retries for the POST, preventing duplicate uploads on a lost response.
- After the server returns a document ID, polls status at 2.5-second intervals while the dialog is open and the result is not terminal. Polling pauses while the dialog is closed or the page is hidden.
- Shows _identifying_, _extracting_ and _waiting to retry_ stages without fabricated percentages.
- `NOT_PO` is a successful negative classification and **never appears in Requests**.
- A processing `FAILED` state shows an error and its code rather than presenting a non-PO result or successful Request.
- A status-fetch error offers a retry; the uploaded document remains tracked locally while the dialog stays mounted.
- **Review Request** is enabled only when `classification=PO`, extraction is `SUCCEEDED`, the Request is `PENDING_REVIEW` and the backend provides a positive `requestId`. Clicking navigates to `/requests/{requestId}`.
- The Requests list and summary queries are invalidated when a Request is created and again when extraction finishes, so the next fetch reflects the actual backend state. The existing Requests page continues refreshing every 20 seconds even if the dialog is closed.
- Uploads continue server-side when the dialog is closed; status tracking inside the dialog pauses. Reopening resumes tracking. "Upload another" resets the dialog only after a terminal result.

## UI scope

Implemented within the existing Requests screen, with no new route or unrelated screens. Preserves semantic colors, shared components and the dark shell. Modal sections use their own padding and edge-to-edge dividers. Existing placeholders remain for Request Review, Gmail management and Processing Issues; those are later frontend steps.

## Backend configuration alignment

The frontend default maximum file size is 20 MiB, matching the backend default `APP_DOCUMENT_MAX_UPLOAD_BYTES=20971520`. If the backend limit is changed, update the frontend constant in `src/ui/features/requests/upload/upload-file-validation.ts` accordingly. The backend remains authoritative for size and document validity.
