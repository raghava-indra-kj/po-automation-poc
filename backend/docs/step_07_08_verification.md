# Step 7–8: Gmail OAuth and synchronization

## Scope

This step adds Google OAuth (Gmail read-only, OpenID `sub` and verified email), encrypted token persistence, refresh/reconnect/disconnect, explicit Gmail synchronization, page-limit resume, and worker handlers for `FETCH_MESSAGE` and `DOWNLOAD`. Existing `IDENTIFY` and `EXTRACT` handlers are reused without implementing a second AI pipeline.

**No users/login, no Gmail mutation, no production deployment, no scheduled recurring sync.** `POST /gmail/sync` initiates discovery, and the existing worker automatically executes all registered processing stages after records are committed.

## Google Cloud setup (local testing)

1. Create/select a Google Cloud project and enable the **Gmail API**.
2. Configure the OAuth consent screen, add a test user if your application is in Testing, and request `openid`, `email`, and `https://www.googleapis.com/auth/gmail.readonly`.
3. Create an OAuth Client ID of type **Web application**.
4. Register precisely `http://127.0.0.1:8000/api/v1/gmail/callback` as an authorized redirect URI. Access `/api/v1/gmail/connect` on that same `127.0.0.1` hostname so the browser retains the OAuth state cookie.
5. Generate the encryption key once (keep it out of Git):

```powershell
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

6. Configure your existing `backend/env/.env`:

```env
APP_GMAIL_CLIENT_ID=...apps.googleusercontent.com
APP_GMAIL_CLIENT_SECRET=...
APP_GMAIL_TOKEN_ENCRYPTION_KEY=...generated-key...
APP_GMAIL_REDIRECT_URI=http://127.0.0.1:8000/api/v1/gmail/callback
APP_GMAIL_SYNC_QUERY="newer_than:7d has:attachment"
APP_GMAIL_SYNC_PAGE_SIZE=25
APP_GMAIL_SYNC_MAX_PAGES=10
```

Do not regenerate `APP_GMAIL_TOKEN_ENCRYPTION_KEY` after OAuth connection: old encrypted tokens would become unreadable. Google may require OAuth app verification for real-world usage of the restricted Gmail scope; use Google consent-screen test users for the local POC.

## Install / migrate

```powershell
cd D:\Projects\pocs\po-automation\backend
uv lock
uv sync --locked
uv run alembic -c alembic.ini upgrade head
uv run pytest -q
uv run backend-dev
```

The additive migration `0002_gmail_document_metadata` adds `source_documents.sender_email`, `source_documents.email_subject`, and `gmail_sync_runs.next_page_token`. It preserves all Step 1–6 data. The original 10 tables and PO data schema remain unchanged.

The previous `uv.lock` is included for history, but because the new `cryptography` dependency has been added, regenerate the lock locally before `uv sync --locked`.

## API endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/v1/gmail/status` | Current connection and last sync run |
| GET | `/api/v1/gmail/connect` | Browser navigation to Google consent (not AJAX) |
| GET | `/api/v1/gmail/callback` | OAuth callback; exchanges code and persists encrypted tokens |
| DELETE | `/api/v1/gmail/connection` | Forget local credentials, preserve imported PO data |
| POST | `/api/v1/gmail/sync` | Discover eligible Gmail messages and queue `FETCH_MESSAGE` jobs |

The callback currently displays a JSON success response. A future frontend can navigate the browser to `GET /gmail/connect` and then poll `GET /gmail/status` after returning from Google.

For discovery, send:

```http
POST http://127.0.0.1:8000/api/v1/gmail/sync
```

A sync returns `202` with counts and `SUCCEEDED` or `PARTIAL`. A completely failed sync records the failure and returns a Problem Details error; inspect `GET /gmail/status` for the last run's failure. Synchronization history is distinct from downstream document processing.

## Pipeline and idempotency

1. `POST /gmail/sync` lists Gmail message IDs using the configured query and stores `gmail_sync_runs` and `gmail_messages`.
2. One `FETCH_MESSAGE` job per Gmail message reads MIME part metadata. Only PDF, DOCX and XLSX attachments create `source_documents` and `DOWNLOAD` jobs.
3. A `DOWNLOAD` job fetches the attachment (including inline MIME data), validates it through the existing storage logic, and enqueues `IDENTIFY`.
4. `IDENTIFY` returns only `PO` or `NOT_PO`. Non-PO files and temporarily stored Gmail sender/subject/filename metadata are discarded, while minimal tracking records remain.
5. A positive PO creates `po_requests`, copies sender/subject, and enqueues `EXTRACT`. The existing Step 5 pipeline saves the fixed PO fields and sets the Request to `PENDING_REVIEW`.

Unique database keys prevent duplicate messages, attachments, and jobs on repeated sync. Jobs retain per-attempt history and retry independently. Page-limited or interrupted synchronization resumes from its stored page token; a completed sync starts a fresh scan. A stale page token rejected by Gmail is cleared so a later sync can restart discovery.

The worker remains intentionally single-threaded for the local demo. Each HTTP operation is outside the database transaction. A result that cannot be committed has its newly downloaded file cleaned up when possible.

If AI is not configured, Gmail `FETCH_MESSAGE` and `DOWNLOAD` still run; `IDENTIFY` jobs remain pending without false classifications.

## Error scenarios

| Event | Behavior |
|---|---|
| Gmail HTTP 429/5xx or timeout | Sanitized failure, automatic retry for processing stages |
| Gmail API 401 | Attempt token refresh; reauthorization required if credentials are invalid |
| Invalid/oversized attachment | Terminal `DOWNLOAD` failure, reported via processing issues |
| Invalid message MIME | Terminal `FETCH_MESSAGE` failure |
| `NOT_PO` | Successful classification; no Request |
| Invalid classification/extraction response | Existing independent AI retry handling |
| Gmail discovery HTTP failure | `gmail_sync_runs` marked `FAILED`/`PARTIAL`, error available from status |
| Disconnection | Local encrypted credentials cleared, imported records preserved |

Manual retry of failed `FETCH_MESSAGE` or `DOWNLOAD` jobs uses the existing `POST /api/v1/processing/jobs/{id}/retry` endpoint.

## Local safety

- Backend development server must bind to `127.0.0.1`; there is **no application authentication**.
- Use only a test Gmail account. This POC is not intended for hosting on a public server.
- OAuth state is signed, short-lived, and bound to an HttpOnly same-browser cookie.
- OAuth access/refresh tokens are encrypted at rest. No raw Gmail bodies, attachments, tokens, or AI prompts are written to job-error logs.
- Remote Gmail permission is read-only; disconnect revokes **local use** by deleting stored credentials, but does not call Google's remote token-revocation endpoint.
- Gmail message subjects and senders are retained in Requests only for documents identified as POs.
- This integration does not schedule periodic Gmail discovery; synchronization is explicitly started through the API. Downstream processing starts automatically.

## Verification

```powershell
uv run pytest -q tests/test_gmail_oauth_sync.py
uv run pytest -q
uv run alembic -c alembic.ini upgrade head
```

Tests use mocked Google HTTP responses and the existing SQLite database surrogate. Live Gmail OAuth, Python 3.14 and real MySQL concurrency/migrations still require testing on the target machine.
