---
title: "Backend Step 3 — Verification Checklist"
category: "Backend Development"
---

# Step 3 — Verification Checklist

## Automated checks

| Check | Expected |
|---|---|
| Existing Step 1 models/migrations | Unchanged, ten tables |
| Existing Step 2 processing | No regression |
| Upload text PDF | HTTP 202, source document and pending IDENTIFY job |
| Upload DOCX | HTTP 202, source document and pending IDENTIFY job |
| Upload XLSX | HTTP 202, source document and pending IDENTIFY job |
| Status lookup | CamelCase response, no file path leak |
| Corrupt file/signature | RFC 9457 validation response, no records/files |
| Oversized upload | HTTP 413, no partial storage |
| Transaction exception | MySQL rollback + file cleanup |
| Same manual file twice | Two independent documents, without overwriting |
| Path traversal | Storage path rejected |
| PDF text extraction | Page markers included |
| DOCX extraction | Paragraphs, tables and header included |
| XLSX extraction | Sheet and cell coordinates included |
| Malformed document in IDENTIFY handler | Failure/attempt stored by Step 2 engine |

## Verification on local MySQL and Python 3.14

1. Run `uv lock` and `uv sync --locked` from the backend directory.
2. Configure the local `APP_DATABASE_URL` and `APP_DOCUMENT_STORAGE_DIR`.
3. Apply `uv run alembic -c alembic.ini upgrade head`.
4. Run `uv run pytest -q` and formatting/type checks.
5. Upload readable PDF/DOCX/XLSX files and confirm HTTP 202.
6. Inspect `source_documents` and `processing_jobs` for one pending `IDENTIFY` per upload.
7. Poll `/api/v1/documents/{id}/status`, confirming `status=PENDING`, `classification=null` until Step 4.
8. Check the real files in `storage/documents/uploads`; ensure `storage/` isn't tracked by Git.
9. Reject unsupported and oversized files; confirm no additional database records.

No Gmail credentials or AI provider key is needed for Step 3.
