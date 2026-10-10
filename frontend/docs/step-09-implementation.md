# Frontend Step 9 — Processing Issues

## Scope

Replaced the Processing Issues route placeholder with a data-backed operational screen, built on cumulative Frontend Steps 1–8.

### API endpoints

- `GET /api/v1/processing/issues?page=1&pageSize=20[&status=FAILED|RETRY_WAIT]`
- `GET /api/v1/processing/jobs/{jobId}`
- `POST /api/v1/processing/jobs/{jobId}/retry`

The list returns only `FAILED` or `RETRY_WAIT` jobs. The backend permits a manual retry only for `FAILED`; it responds with an updated job status (`PENDING`), **not** a completed or successful processing result.

### UI and behavior

- HeroUI v3 Table, with stage, status, source reference, attempt count, updated time, latest error and actions.
- Internal `sourceDocumentId` and `gmailMessageId` are shown as internal identifiers; the backend does **not** return filenames, Gmail addresses or a Request ID for this screen.
- Native status filter is limited to values supported by FastAPI; status/page are bookmarkable URL params.
- Server pagination is derived from `total` and `pageSize`; out-of-range bookmarks are clamped.
- List and open job details refresh every 15 seconds; the refresh button fetches immediately.
- HeroUI modal shows complete attempt records, including failure code/message, timestamps, duration, retryability, provider/model, HTTP status and provider request ID when provided.
- Manual retry is offered only when the job is `FAILED`, disables duplicate submissions, invalidates affected queries and displays confirmation of scheduling—not completion.
- Empty, loading, fetch-error and mutation-error states use the existing feedback styles and API error mapping.
- Detailed modal header/body/footer have independent padding, full-width boundaries and a subtle tinted icon background, per the approved design system.

### Intentionally excluded

- Source or stage server filters (not supported by the backend).
- Search, sorting, bulk actions or fake processing percentages.
- Fictional source filenames, buyer identities, request links, or workflow data.
- Processing configuration or a new job orchestration system.

## Files

- `src/ui/features/processing/pages/processing-issues-page.tsx`
- `src/ui/features/processing/components/processing-issues-table.tsx`
- `src/ui/features/processing/components/processing-job-dialog.tsx`
- `src/ui/features/processing/processing-issues-queries.ts`
- `src/ui/features/processing/processing-issues-filters.ts`
- `src/ui/features/processing/processing-format.ts`
- `src/ui/features/processing/processing-issues.css`
- `src/ui/features/processing/*.test.ts(x)`
- `src/ui/app-routes.test.tsx` (mock API-backed route)
- `public/locales/en/common.json`

No package dependencies, API contracts, database migrations, shared semantic tokens or unrelated business pages changed.
