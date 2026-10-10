# Frontend Step 5 — Request Review Workspace

## Scope

- Full-width, sidebar-free `/requests/:requestId` workspace using the existing dark top bar.
- Source document viewer on the left; extracted-data editor on the right, with independent scrolling on desktop.
- Responsive stacked layout on narrow viewports.
- HeroUI v3 form controls and a compact HeroUI Table for line items, with an inline complete item editor.
- All 22 PO header fields and all 10 fields per line item. Section headers reuse `SectionCard` and its independent padding, tinted backgrounds and icon treatment.
- Field-level server extraction warnings and client-side invalid-patch feedback.
- Save Changes PATCH sends only changed header fields. `items` is sent only when modified, and then it contains **the entire current draft item collection**, including unchanged rows.
- Save success updates the Request query and invalidates Request list queries.
- Unsaved changes block in-app navigation with a confirmation dialog; a browser reload/close also triggers the native unsaved warning.
- Accepted, rejected, failed or processing Requests are read-only. Accept/Reject actions are intentionally deferred to Step 6.

## Actual backend operations

| Operation        | Endpoint                             | Behavior                                                            |
| ---------------- | ------------------------------------ | ------------------------------------------------------------------- |
| Fetch Request    | `GET /api/v1/requests/{id}`          | Zod validated, including nullable business fields and line items    |
| Source file      | `GET /api/v1/requests/{id}/document` | Inline PDF, attachment response for DOCX/XLSX                       |
| Save corrections | `PATCH /api/v1/requests/{id}`        | Diff-based header PATCH, full list replacement when `items` changed |

The backend is the authority for PO acceptance and further validation. Do not invent data in missing fields or silently calculate amounts.

## Modules

- `review/review-draft.ts`: immutable draft cloning, dirty comparison, minimal PATCH, full list replacement, validation paths.
- `review/review-field.tsx`: HeroUI TextField wrapper with warnings and errors.
- `review/request-document-viewer.tsx`: inline PDF and truthful Word/Excel download fallback.
- `review/request-items-editor.tsx`: compact HeroUI table with full inline editing of one selected item.
- `pages/request-review-page.tsx`: query, update mutation, guarded navigation and section composition.
- `review/request-review.css`: self-contained two-pane layout and responsive behavior.

React Router's bootstrap now registers the unchanged route tree through `createBrowserRouter`/`RouterProvider`. This is necessary because `useBlocker` needs a data-router context to block router-managed transitions (including browser Back). Other routes and shells are unchanged.

## UX restrictions

- No working-looking Accept or Reject buttons yet. They belong to Step 6.
- PDF zoom/progress percentages are not fabricated.
- DOCX/XLSX documents are not described as inline previews.
- Do not send a partially edited line-item list; either omit `items` or send the full replacement list.
- A save failure leaves unsaved edits intact.
- An extracted warning is hidden for a field that has been locally corrected until the backend recalculates warnings on save.
