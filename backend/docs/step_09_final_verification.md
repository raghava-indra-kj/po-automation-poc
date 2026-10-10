---
title: "PO Automation — Step 9 Final Verification"
category: "Backend Development"
---

# Step 9 — Demo Reset and Final Backend Verification

## Scope

This is the cumulative backend for Steps 1–9. Step 9 adds a local-only demonstration reset API and verifies that the existing upload → identification → extraction → review → accepted PO and Gmail ingestion flows remain intact.

- **No new tables, migrations, or runtime dependencies.** The existing 10-table schema and two Alembic revisions remain authoritative.
- **No application login.** The development server binds to `127.0.0.1`; destructive reset additionally verifies a loopback client address. Do not expose this POC on a public network.
- **No export implementation.** Export remains a separate future requirement.

## Reset API

`POST /api/v1/demo/reset` — required JSON:

```json
{
  "scope": "gmail",
  "confirmation": "RESET"
}
```

Valid `scope` values are `gmail` and `all`. Confirmation must be the exact string `RESET`. All other values produce validation errors.

`gmail` removes Gmail-originated Requests, confirmed Orders, their line items, tracked source documents, processing jobs/attempts, Gmail messages and sync runs. **Manual uploads and their Requests/Orders remain intact.**

`all` removes the same categories **for both Gmail and manual uploads**. It also sweeps orphaned files with the application's generated UUID-based names inside its dedicated `storage/documents/uploads` directory; never point this directory at arbitrary personal files.

Both scopes **preserve `gmail_connections`**, including account identity and encrypted local credentials. They clear `last_synced_at`. No Gmail API deletion or modification is performed: the mailbox and original emails are unchanged. After either reset, Gmail message IDs can be rediscovered and reprocessed.

Example successful response:

```json
{
  "scope": "gmail",
  "deleted": {
    "purchaseOrders": 1,
    "poRequests": 1,
    "sourceDocuments": 2,
    "gmailMessages": 2,
    "gmailSyncRuns": 1,
    "processingJobs": 7,
    "processingAttempts": 7
  },
  "filesDeleted": 1,
  "fileCleanupFailures": 0
}
```

Counts describe successfully committed database deletions. Document deletion happens **after commit**, so `fileCleanupFailures > 0` means records were deleted but some physical files were not. Errors are counted and logged without local paths or confidential content. Repeating an `all` reset attempts to remove eligible orphaned documents.

### Local use (PowerShell)

```powershell
$body = @{ scope = "gmail"; confirmation = "RESET" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8000/api/v1/demo/reset" -ContentType "application/json" -Body $body

# For a completely fresh demonstration:
$body = @{ scope = "all"; confirmation = "RESET" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8000/api/v1/demo/reset" -ContentType "application/json" -Body $body
```

A reset returns `409 Conflict` when an existing reset, Gmail sync, document ingestion or worker stage is active. Wait for processing to finish and retry; it never forcibly interrupts a live API call.

Requests arriving from non-loopback client addresses are rejected with `403 Forbidden`. This safeguard does **not** replace user authentication for a deployed application.

### Deletion order

1. Remove affected confirmed `purchase_orders` (confirmed line items cascade).
2. Remove affected `po_requests` (draft line items cascade).
3. For a full reset, remove `source_documents` (jobs/attempts cascade). For Gmail-only reset, removing Gmail messages cascades Gmail source documents and their jobs/attempts.
4. Remove `gmail_messages`, followed by `gmail_sync_runs` (messages reference first-seen sync runs with `RESTRICT`).
5. Reset Gmail connection's last-sync time, without changing stored OAuth credentials.
6. Commit MySQL transaction. Only afterward delete associated source files.

If the database operation fails, the SQL transaction rolls back and **no source files are deleted**.

## Local installation and verification

From `D:\Projects\pocs\po-automation\backend`, preserve your existing `env/.env` and `storage` directory when updating the code.

```powershell
uv lock
uv sync --locked
uv run alembic -c alembic.ini upgrade head
uv run alembic -c alembic.ini current
uv run pytest -q
uv run ruff check .
uv run ruff format --check .
uv run ty check
uv run backend-dev
```

The MySQL database must already exist, and `APP_DATABASE_URL` must point to it (URL-encode password special characters). To connect Gmail, configure the Google credentials and Fernet encryption key described in `step_07_08_verification.md`. To enable actual AI processing, configure `APP_AI_BASE_URL`, `APP_AI_API_KEY` and `APP_AI_MODEL`. Otherwise AI stages remain queued.

The source uses Python 3.14.8 as specified by the base scaffold. The execution environment used for this archive provided Python 3.13.5 and no running MySQL server, so successful local MySQL/Python 3.14 migration execution, actual AI responses and Google OAuth consent **have not been independently verified here**. The inherited `uv.lock` also needs regeneration using `uv lock` on your development machine with Python 3.14 available.

## Verification coverage

The automated suite includes:

- Fixed PO schema, MySQL ORM mappings, and offline Alembic upgrade/downgrade SQL.
- PDF, DOCX, XLSX validation and safe storage; unreadable documents and rollback.
- Durable processing jobs, automatic retries, failure/attempt history and restart recovery.
- Strict `PO`/`NOT_PO` classification and separate AI extraction with fake provider responses.
- Request review, corrections, acceptance/rejection and independent confirmed PO snapshots.
- Mocked Gmail OAuth, paging, sync, attachment download, deduplication and failure recovery.
- Gmail-only reset preserving manual documents, Requests, Orders, and Gmail connection credentials.
- Full reset, orphan-file sweep, repeated reset idempotency, SQL rollback and post-commit file deletion failure.
- Reset refusal during active sync, upload or processing; local-host restriction and confirmation validation.
- Mocked Gmail → accepted PO → reset → re-sync and full HTTP manual upload → accepted PO → reset integration paths.

Review the generated `docs/mysql_migrations_preview.sql` for the complete two-revision offline MySQL SQL. It is for inspection; **run Alembic migrations rather than executing that file manually**.

## Known scope limitations

- Scanned/image-only PDFs have no OCR/vision fallback; supply text-readable samples.
- Extraction accuracy against actual customer documents depends on the configured AI provider/model and requires manual review.
- The background worker and in-process reset guards are designed for a **single local backend process**; do not run multiple replicas of this unauthenticated POC.
- Gmail discovery starts only when `/api/v1/gmail/sync` is called; later download/identify/extract stages run automatically.
- Gmail-only reset cannot identify a previously orphaned file that has already lost its association with a Gmail record. A full reset sweeps eligible orphaned UUID files.
- No export API, configurable templates, multi-user access or ERP integration are included.
