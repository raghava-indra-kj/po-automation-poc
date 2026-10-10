---
title: "PO Automation — Step 6 Verification"
category: "Backend Development"
---

# Step 6 — Requests and Purchase Orders

## Implemented

The eight method/path endpoints below extend the cumulative Step 1–5 FastAPI backend. No additional tables or database migrations are needed.

| Method | Endpoint | Behavior |
|---|---|---|
| `GET` | `/api/v1/requests` | Paginated identified PO Requests; filter by `status`, `source`, `search` |
| `GET` | `/api/v1/requests/{id}` | Source metadata, nested 32-field PO, line items, warnings, extraction status |
| `PATCH` | `/api/v1/requests/{id}` | Partially correct a pending-review Request |
| `GET` | `/api/v1/requests/{id}/document` | Inline PDF preview or DOCX/XLSX attachment |
| `POST` | `/api/v1/requests/{id}/accept` | Validate and copy confirmed PO header/items atomically |
| `POST` | `/api/v1/requests/{id}/reject` | Reject a pending-review Request with a reason |
| `GET` | `/api/v1/purchase-orders` | Paginated accepted POs, search by PO number/buyer/supplier |
| `GET` | `/api/v1/purchase-orders/{id}` | Confirmed immutable business snapshot and items |

There are eight HTTP method/path pairs. `GET` and `PATCH` share one Request path.

## Review and correction contract

Business fields follow the existing nested extraction structure. The following PATCH example changes two header fields and **replaces all draft items**:

```http
PATCH /api/v1/requests/123
Content-Type: application/json
```

```json
{
  "poNumber": "PO-2026-123",
  "buyer": {"name": "Sample Distributor"},
  "items": [
    {"lineNumber": 1, "description": "Hair Color Cream 1N", "quantity": "12.000", "unitPrice": "245.0000"},
    {"lineNumber": 2, "description": "Developer 20 Vol", "quantity": "5.000"}
  ]
}
```

Rules:

- Only `PENDING_REVIEW` Requests can be edited, accepted or rejected; other states return **409 Conflict**.
- Omitted scalar/nested fields are preserved; explicit `null` clears an optional scalar.
- Nested party/total objects are partial updates; omitted fields within them stay unchanged.
- If `items` is omitted, existing draft line items remain unchanged.
- If `items` is supplied, **the entire item collection is replaced** atomically. An empty array removes all draft items. Duplicate line numbers or invalid values return **422**.
- Supplying `null` for an entire nested section or for `items` is invalid.
- The response contains the same fixed 22-header/10-item PO structure and refreshed deterministic warnings.
- `Decimal` money/quantity values serialize as exact decimal strings in JSON (for example, `"245.0000"`), not floating-point approximations.

## Acceptance and rejection

```http
POST /api/v1/requests/123/accept
```

- The Request must have `poNumber`, `poDate`, `buyer.name`, `supplier.name`, and at least one item.
- Every accepted item requires a nonblank `description` and positive `quantity`.
- Acceptance locks the Request row, inserts the confirmed PO header and all items, sets `ACCEPTED`, and commits one transaction.
- The unique source-request key and row lock prevent duplicate accepted POs; a repeated accept call returns the original accepted PO (safe retry).
- Accepted PO data is a new independent snapshot and is read-only through all Step 6 endpoints.
- Validation failures return **422**, and the Request remains editable.

```http
POST /api/v1/requests/123/reject
Content-Type: application/json
```

```json
{"reason": "Duplicate or invalid customer request"}
```

Only pending-review Requests can be rejected; a nonblank reason is required.

## Lists and original documents

`GET /api/v1/requests?page=1&pageSize=20&status=PENDING_REVIEW&source=UPLOAD&search=2026`

The response includes `items`, `page`, `pageSize`, `total`, and `totalPages`. Sorting is newest received first with Request ID as a stable tie-breaker; accepted PO listing is newest accepted first.

Only documents identified as `PO` create Requests. Unrelated emails, classified `NOT_PO` documents, and failed/unclassified identification jobs never enter the Request list.

The original document endpoint uses the stored opaque storage key, validates the resolved path against the storage root, and sends `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`. PDF is served inline; DOCX and XLSX are attachments. There is no endpoint exposing raw local filesystem paths.

## Tests and limitations

```powershell
uv run pytest -q
uv run ruff check .
uv run ruff format --check .
uv run ty check
```

The offline end-to-end tests cover `PO`/`NOT_PO` identification, the Step 5 extraction, Request corrections, missing fields, item replacement, acceptance, rollback, duplicate operations, rejection, search/pagination, error status, file previews, and original-file downloads.

The database test surrogate uses SQLite for most functional tests. **Run the existing live-MySQL integration test and migration checks on your own MySQL 8 installation before marking this step fully verified.** The local development environment used for this ZIP does not include the scaffold's pinned Python 3.14 or Ruff/ty tools.

## Deferred

- Gmail OAuth (Step 7).
- Gmail sync and attachment ingestion (Step 8).
- Demo-data reset and end-to-end live verification (Step 9).
- Export API and frontend implementation.
