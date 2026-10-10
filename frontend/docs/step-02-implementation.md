---
title: 'PO Automation — Frontend Step 2 Implementation'
category: 'Frontend Development'
---

# Step 2 — Shared UI and API Foundation

This checkpoint includes Steps 1–2. It does not implement Requests, review, Purchase Orders, Gmail or processing screens; their routes remain explicitly labelled as unfinished.

## Existing scaffold preserved

HeroUI v3, React, Vite, React Router, TanStack Query, the existing Axios client, RFC 9457 error mapping, i18next and all semantic colors were reused. No packages were added, and `pnpm-lock.yaml` was not regenerated.

## Shared UI components

| Component      | Responsibility                                                     |
| -------------- | ------------------------------------------------------------------ |
| `SectionCard`  | HeroUI Card with independent `Header`, `Body` and `Footer` regions |
| `EntityAvatar` | HeroUI Avatar with company initials or document-icon fallback      |
| `SourceBadge`  | Gmail logo or manual-upload icon                                   |
| `StatusChip`   | HeroUI soft Chip for actual backend statuses                       |
| `DetailField`  | Read-only value with a display-only null placeholder               |
| `EmptyState`   | Concise empty list feedback                                        |
| `ErrorState`   | Safe API-error presentation with optional retry action             |

`SectionCard` root has **no padding**. The header, content and footer each control their own padding; dividing borders run the full card width. Headers are low-contrast variants of the existing theme accent/success/warning/danger colors. These styles are scoped in `src/ui/styles/components.css` and do not alter `semantics.css`.

Example composition:

```tsx
<SectionCard>
    <SectionCard.Header title="PO Information" icon={FileText} tone="accent" />
    <SectionCard.Body>...</SectionCard.Body>
    <SectionCard.Footer>...</SectionCard.Footer>
</SectionCard>
```

## API structure

`src/infra/api/po-automation/` defines the backend service boundary on top of the scaffold's existing Axios implementation:

- `client.ts`: common API base URL and one Zod-validating request function.
- `contracts/common.ts`: 32-field fixed PO structure, dates, decimal strings and statuses.
- `contracts/requests.ts`: Request list/detail, PATCH and accept/reject responses.
- `contracts/orders.ts`: accepted Purchase Order list/detail.
- `contracts/documents.ts`: upload and document-processing status.
- `contracts/processing.ts`: issues, jobs and attempts.
- `contracts/gmail.ts`: Gmail connection and sync status.
- `contracts/demo.ts`: reset payload and result.
- Service modules: named endpoint functions, including upload and OAuth navigation URL.
- `src/ui/query/po-query-keys.ts`: common query identities for future TanStack Query hooks.

**Important wire-contract rules:**

- JSON response shapes match the actual FastAPI Pydantic contracts; no synthetic `data`/`success` wrapper is used.
- Nullable PO fields stay `null`. Decimals in responses are validated as strings instead of coerced to JavaScript numbers.
- Source documents are only `GMAIL` or `UPLOAD`. Identification is `PO` or `NOT_PO` (plus `null` while pending); `UNCERTAIN` is not accepted.
- Technical job statuses are distinct from Purchase Order decision statuses.
- Requests are not created for `NOT_PO` classification.
- PATCH `items` is a **complete replacement** of draft items, not individual line-item patches.
- Error mapping now also retains the backend's namespaced `code` field (`requests.not_editable`, etc.).
- Google OAuth connect returns a browser-navigation URL; it is **not** an Axios JSON GET call.

## Environment

Copy `env/.env.example` to `env/.env` if necessary, preserving any existing local `.env`:

```env
VITE_APP_TITLE="PO Automation"
VITE_API_BASE_URL=http://127.0.0.1:8000/api/v1
```

If the frontend is at `http://localhost:5173`, confirm that the Python backend's CORS setting allows that origin. No AI or Google credentials belong in the frontend.

## Out of scope

The current screen routes still show the Step 1 placeholders. Component integration, table screens, editing, background polling, user actions and actual browser-based API testing will be delivered in their own planned steps.
