---
title: "Backend Steps 4 and 5 — Verification Guide"
category: "Backend Development"
---

# Steps 4–5 Verification Guide

## Automated checks

| Scenario | Expected result |
|---|---|
| Upload readable PDF/DOCX/XLSX | `IDENTIFY` job persisted |
| Classifier returns `PO` | Source classified, one Request and `EXTRACT` job created |
| Classifier returns `NOT_PO` | No Request or extract job; ignored file discarded |
| Classifier returns any other value | `ai.invalid_schema`, retry, no Request |
| Identification times out | Retry IDENTIFY only; no classification until success |
| Extractor returns valid 32-field PO | Header and items stored; `PENDING_REVIEW` |
| Extractor omits a required JSON key | `ai.invalid_schema`, retry without partial saves |
| Extractor returns missing business value as null | Stored as null; deterministic warning |
| Duplicate line numbers | Invalid schema; no items inserted |
| Monetary totals disagree | Review warning, not a technical retry |
| Extraction exhausts retries | Request `FAILED`; error attempt history retained |
| Manual extraction retry | Request returns `PROCESSING`; prior attempts retained |
| AI HTTP 401/403/400 | Nonretryable error |
| AI HTTP 429/503 or timeout | Retryable error |
| Oversized document | Explicit nonretryable failure; no silent truncation |
| Scanned PDF has no text | Identification `FAILED`, not `NOT_PO` |
| Missing AI credentials | Jobs remain pending; no false success |
| No new migration | Existing schema remains valid |

## Manual verification on Windows with MySQL and AI

1. Extract the cumulative ZIP over the project root (preserving your `env/.env`).
2. Run `uv lock`, `uv sync --locked`, and `uv run alembic -c alembic.ini upgrade head`.
3. Set `APP_AI_API_KEY`, `APP_AI_MODEL`, and a compatible `APP_AI_BASE_URL`.
4. Start the API with `uv run backend-dev`.
5. Upload a known PO PDF, DOCX or XLSX via `/docs` or `curl.exe`.
6. Poll `/api/v1/documents/{id}/status` until `classification=PO`, then until `requestStatus=PENDING_REVIEW`.
7. Query MySQL: `SELECT id, source_document_id, status, po_number FROM po_requests ORDER BY id DESC;`.
8. Query MySQL: `SELECT request_id, line_number, product_code, quantity FROM po_request_items ORDER BY request_id, line_number;`.
9. Upload a known non-PO; verify no `po_requests` record and its file was deleted.
10. Simulate a bad API key or a provider outage and inspect `/api/v1/processing/issues` and per-job attempts.
11. Run `uv run pytest -q`, `uv run ruff check .`, `uv run ruff format --check .`, and `uv run ty check`.

## Known limits

- Tested only with mocked AI calls; live extraction quality is not yet verified.
- Only text-readable PDFs; no image-only PDF OCR or vision path.
- MySQL concurrency and Python 3.14 verification remain to be run on the user's local environment.
- Accepted Purchase Orders and review endpoints are implemented in Step 6, not here.
