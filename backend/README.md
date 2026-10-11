---
title: "PO Automation Backend — Complete POC (Steps 1–9)"
category: "Backend Development"
---

# PO Automation Backend — Steps 1–9

This cumulative backend builds on the provided FastAPI scaffold. It includes the MySQL model/migration foundation (Step 1), durable processing jobs and attempt history (Step 2), safe PDF-only uploads and document readers (Step 3), AI `PO`/`NOT_PO` identification (Step 4), extraction into the fixed 32-field PO schema (Step 5), Request review/accept/reject plus confirmed Purchase Order APIs (Step 6), Gmail OAuth/sync (Steps 7–8), and local-only scoped demo reset (Step 9).

**Still out of scope:** export, frontend changes, production authentication, and OCR/vision for scanned PDFs. See [Step 9 final verification](docs/step_09_final_verification.md).

## Prerequisites

- Python **3.14.x**, as required by the supplied scaffold.
- `uv` package manager.
- MySQL 8.0.16+ with database `po_automation`.
- An API key and model served by a **compatible `/chat/completions` JSON endpoint** for live AI processing.

## Setup on Windows

Open PowerShell in `D:\Projects\pocs\po-automation\backend`:

```powershell
uv lock
uv sync --locked
if (!(Test-Path env/.env)) { Copy-Item env/.env.example env/.env }
```

Edit `env/.env`, especially database and AI settings:

```env
APP_DATABASE_URL=mysql+pymysql://po_user:encoded_password@127.0.0.1:3306/po_automation?charset=utf8mb4
APP_AI_ENABLED=true
APP_AI_BASE_URL=https://api.openai.com/v1
APP_AI_API_KEY=your_actual_key
APP_AI_MODEL=your_supported_model
APP_AI_JSON_MODE=true
APP_PROCESSING_ENABLED=true
APP_DOCUMENT_STORAGE_DIR=./storage/documents
```

**IMPORTANT:** `APP_AI_BASE_URL` must be the provider **API** root with `/v1`, not a website URL such as `https://openai.com`. If using a different provider, it must implement the same `/chat/completions` response shape. Disable JSON mode via `APP_AI_JSON_MODE=false` only when the compatible provider does not accept `response_format: {"type":"json_object"}`. Configure an API model your provider actually supports.

The application intentionally permits *both* the API key and model to be absent during database/setup work; incoming documents then remain queued until AI credentials are configured and the app is restarted. Setting only one of key/model is a startup configuration error. Set `APP_AI_ENABLED=false` to disable AI handlers explicitly.

If necessary, create the MySQL database:

```sql
CREATE DATABASE IF NOT EXISTS po_automation
    CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
```

Apply the existing migration and start the API:

```powershell
uv run alembic -c alembic.ini upgrade head
uv run pytest -q
uv run backend-dev
```

The default API root is `http://127.0.0.1:8000/api/v1`, and development OpenAPI is available at `http://127.0.0.1:8000/docs`.

## Usage — manual uploads and automatic processing

```powershell
curl.exe -F "file=@D:\path\to\purchase-order.pdf" http://127.0.0.1:8000/api/v1/requests/upload
```

The upload returns **202 Accepted** with an opaque `documentId` and `identificationJobId`. The background worker performs these independent stages:

1. `IDENTIFY`: read the stored document and request strict `{"classification":"PO"}` or `{"classification":"NOT_PO"}`.
2. For `NOT_PO`, retain minimal tracking metadata, discard the stored document file and stop.
3. For `PO`, atomically store a `PO` classification, create a `po_requests` record and queue the `EXTRACT` job.
4. `EXTRACT`: read the document again, obtain the fixed structured JSON, validate all fields, then atomically persist the PO header, line items and deterministic review warnings.
5. Mark the Request `PENDING_REVIEW`. A reviewer can then correct, accept, or reject it through the Step 6 API. Only acceptance creates a confirmed Purchase Order.

Requests have a stable random reference such as `REQ-7K9M2X8P4Q6D`. The API accepts this reference in
`/api/v1/requests/{reference}` and its edit, accept, reject and document endpoints. Browser links use the reference;
numeric IDs remain internal relational keys. Existing numeric links remain supported, and the frontend redirects
them to the reference URL. Migration `0004_random_request_references` backfills existing Requests without changing
their IDs, relationships or audit timestamps. References use 12 random symbols excluding `0`, `1`, `I` and `O`, with
a database uniqueness constraint and collision retries during creation.

If extraction ultimately fails after retries, the Request becomes `FAILED`. A manual retry resets the Request to `PROCESSING` and preserves all attempt history. Identification failures create **no Request**; they can be inspected and retried through the processing APIs.

**No third document outcome:** Classification is strictly `PO` or `NOT_PO`; an API timeout, unreadable document or invalid AI output is a processing failure, not `NOT_PO` or `UNCERTAIN`.

## Existing Step 1–5 API endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/api/v1/requests/upload` | Upload PDF only |
| `GET` | `/api/v1/documents/{document_id}/status` | Identification, extraction, Request ID and processing status |
| `GET` | `/api/v1/processing/issues` | Failed/retrying jobs |
| `GET` | `/api/v1/processing/jobs/{job_id}` | Job and attempt history |
| `POST` | `/api/v1/processing/jobs/{job_id}/retry` | Restart a terminally failed stage |
| `GET` | `/health` | Backend health |

Document status includes `classification` (`PO`, `NOT_PO`, or `null` while processing), `identificationJobId`, `extractionJobId`, `extractionStatus`, `requestId`, `requestStatus`, and the latest stage error. It never exposes local storage paths or raw AI responses.

### Status example after extraction

```json
{
  "documentId": 125,
  "source": "UPLOAD",
  "originalFilename": "example.pdf",
  "mimeType": "application/pdf",
  "classification": "PO",
  "identificationJobId": 500,
  "status": "SUCCEEDED",
  "attemptCount": 1,
  "lastErrorCode": null,
  "lastErrorMessage": null,
  "requestId": 201,
  "receivedAt": "2026-10-09T09:30:00Z",
  "extractionJobId": 501,
  "extractionStatus": "SUCCEEDED",
  "requestStatus": "PENDING_REVIEW"
}
```

## Step 6 — Review and confirmed orders

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/v1/requests` | Paginate and filter identified PO Requests |
| `GET` | `/api/v1/requests/{id}` | PO header, items, document, warnings and extraction status |
| `PATCH` | `/api/v1/requests/{id}` | Correct header, totals or replace item list |
| `GET` | `/api/v1/requests/{id}/document` | Secure source PDF preview or DOCX/XLSX download |
| `POST` | `/api/v1/requests/{id}/accept` | Validate and atomically create confirmed PO plus items |
| `POST` | `/api/v1/requests/{id}/reject` | Reject with a required reason |
| `GET` | `/api/v1/purchase-orders` | Paginated confirmed POs |
| `GET` | `/api/v1/purchase-orders/{id}` | Immutable confirmed PO snapshot |

Only `PENDING_REVIEW` Requests can be edited or rejected and accepted for the first time; a repeated acceptance returns the original Purchase Order. The PATCH body uses the same nested camelCase business fields as extraction; omitted fields remain unchanged. **Providing `items` replaces the full line-item array.** Monetary/quantity values are JSON decimal strings for lossless serialization. Source Requests cannot be changed through these endpoints once accepted. See `docs/step_06_verification.md` for working examples.

## Processing, retries and errors

- External AI calls occur **outside** MySQL transactions.
- Successful classification, Request creation and next-job creation are committed atomically.
- Successful extraction and PO field/item storage are committed atomically.
- Provider 429, timeouts and HTTP 5xx are retryable. Authentication/configuration errors (401/403/4xx) normally are not.
- Malformed JSON and invalid fixed-schema output are treated as retryable errors, limited by the existing attempt budget (3 attempts by default).
- Each attempt retains sanitized error codes/messages, HTTP status when applicable, provider/model and provider request ID; raw document content and prompts are never stored in processing attempts.
- Permanent extraction failure marks the Request `FAILED`; a manual retry preserves previous failures and starts a new attempt cycle.
- File read failures (including image-only/scanned PDFs with no readable text) are recorded as errors and **not** classified as `NOT_PO`.
- Documents exceeding AI text limits fail explicitly instead of silently dropping unprocessed lines.
- Files classified `NOT_PO` are discarded after successful classification commit. A crash or cleanup failure can leave an orphaned file; a full Step 9 demo reset sweeps eligible orphaned files.

## Fixed structured extraction schema

The extracted result contains these fields (all absent scalars must be JSON `null`):

- PO: `poNumber`, `poDate`, `currency`.
- Buyer/supplier: `buyer` and `supplier`, each with `name`, `address`, `gstin`.
- Billing/shipping: `billTo` and `shipTo`, each with `name`, `address`.
- Items: repeated `lineNumber`, `productCode`, `description`, `hsnCode`, `quantity`, `uom`, `packSize`, `unitPrice`, `taxRate`, `lineAmount`.
- Totals: `subtotal`, `discountAmount`, `taxRate`, `taxAmount`, `grandTotal`.
- Delivery: `requestedDeliveryDate`, `deliveryInstructions`, `paymentTerms`, `notes`.

`PORequest` holds 22 business header fields; `PORequestItem` holds 10 fields for each line. Business-required fields are checked during acceptance (Step 6). Missing fields trigger review warnings, **not** fabricated replacements. Dates are normalized to `YYYY-MM-DD`; amounts use `Decimal`.

INR is the application's fixed currency. Extraction always uses `INR`, API responses expose only `INR`, and currency is excluded from review PATCH payloads. The UI displays monetary values with ₹ and Indian digit grouping; unit prices retain up to four decimal places. Detail screens omit the redundant currency field.

Run `uv run alembic -c alembic.ini upgrade head` before starting the updated app. Revision `0003_fixed_inr_currency` standardizes existing request and accepted-order currency codes to `INR`, adds a non-null `INR` default, and enforces a case-sensitive `INR` check on both tables. It preserves numeric amounts, line items and audit timestamps; it does not convert amounts using exchange rates. Downgrade relaxes the currency constraints but does not restore previous currency codes. Original uploaded PDFs remain unchanged.

## File layout introduced in Steps 4–5

```text
src/po_automation/
├── infra/ai/client.py                # OpenAI-compatible provider adapter / JSON validation / safe errors
├── features/po_processing/
│   ├── contracts.py                  # Strict classification and structured PO models
│   ├── prompts.py                    # Versioned prompt texts / JSON shape
│   └── service.py                    # IDENTIFY and EXTRACT stage handlers + commit callbacks
├── features/processing/             # Existing worker, with lifecycle hooks for Request failures/retries
└── features/documents/              # Existing ingestion, now reports EXTRACT progress too
```

No migrations or new tables were required. This archive preserves the Step 1 schema and Step 2 worker.

## Verification and limitations

```powershell
uv run pytest -q
uv run ruff check .
uv run ruff format --check .
uv run ty check
```

Automated tests use a SQLite surrogate for offline processing tests and mocked AI HTTP responses; they cover all three document formats, strict classification, bad model responses, retry exhaustion, manual recovery, Request/item persistence, status APIs and provider errors. **Live MySQL integration, Python 3.14, actual AI responses, Ruff and ty still require local verification.**

**Lockfile notice:** The inherited `uv.lock` is not up to date with `pyproject.toml`; it must be regenerated using `uv lock` on a machine with the configured Python version and network access. The current changes add `httpx` as an explicit runtime dependency. The implementation environment could not resolve the lock for Python 3.14.8 offline.

**Scanned/image-only PDFs:** No OCR or vision fallback is implemented. A readable-text PDF is needed. OCR/vision can be added separately if your customer samples require it.

**Quality of live extraction:** Strict schema validation tests structural correctness, not whether the model accurately read every amount or line item. Human review remains required and is implemented in Step 6.

## Final verification

**Steps 1–9 are included.** Run the target-machine verification in [Step 9 final verification](docs/step_09_final_verification.md), including real MySQL migration and credential-backed Gmail/AI tests. See `docs/step_06_verification.md` for review and acceptance payload examples.

## Gmail OAuth and synchronization (Steps 7–8)

See [docs/step_07_08_verification.md](docs/step_07_08_verification.md) for local Google Cloud configuration, endpoints, queue behavior and tests.

Steps 7–8 add `cryptography` for authenticated encryption of OAuth tokens and a second additive Alembic migration. Run `uv lock`, `uv sync --locked` and `uv run alembic -c alembic.ini upgrade head` on your Python 3.14 development machine before starting the backend. Keep your existing `env/.env` and token encryption key.


## Step 9 — Demo reset

`POST /api/v1/demo/reset` accepts `{"scope":"gmail","confirmation":"RESET"}` or `{"scope":"all","confirmation":"RESET"}`. Gmail-only reset preserves manual uploads and their Orders; both scopes preserve encrypted Gmail connection credentials and never modify the original Gmail mailbox. The endpoint is **loopback-only** because this POC has no application login. Active Gmail sync, upload or processing returns `409` instead of interrupting a job; document files are removed only after database commit.

See [docs/step_09_final_verification.md](docs/step_09_final_verification.md) for safety conditions, deletion counts, error behavior, test coverage and local setup.
