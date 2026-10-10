# Step 6 — Request Acceptance and Rejection

This checkpoint contains frontend Steps 1–6. It extends the Step 5 immersive review page. All other feature screens retain their existing scope; accepted Purchase Order details remain a placeholder until Step 8.

## Implementation

- The review footer now shows **Reject**, **Save Changes**, and **Accept PO** for `PENDING_REVIEW` Requests. All three disappear for Requests that are no longer reviewable.
- **Accept PO** first verifies that required header/item information appears complete and that changes satisfy the existing PATCH Zod schema. Backend validation remains authoritative.
- A confirmation dialog explains that acceptance creates a confirmed, read-only Purchase Order. If the editor contains unsaved corrections, those corrections are submitted through `PATCH /requests/{id}` first, including the complete item list whenever it changed. `POST /requests/{id}/accept` runs only after PATCH succeeds.
- Confirmed acceptance invalidates Requests list and Purchase Orders query caches, updates the cached Request status, and navigates to `/purchase-orders/{purchaseOrderId}` using the ID from the validated backend response. Navigation bypasses the dirty-edit blocker **only after** backend confirmation. The Purchase Order details screen itself is scheduled for Step 8.
- **Reject** opens a reason dialog using HeroUI v3. The reason is trimmed and must be 1–1000 characters. The backend may still reject invalid input. Pending changes are _not_ saved on rejection; the confirmation tells the user those edits will be discarded. Edits are discarded only after `POST /requests/{id}/reject` succeeds. If rejection fails, the reason, form edits, and Request status remain intact.
- Both operations show pending/error states and disable repeated submission. Successful rejection stays on the now read-only Request page and displays the rejection reason.
- The existing `useBlocker` and `useBeforeUnload` protections remain in place for ordinary navigation away from dirty drafts.
- Buyer/supplier data, 22 header fields, 10 item fields, document preview, status chips, and composable card padding remain as implemented in Step 5.

## Endpoint contracts

| Method  | Route                          | Response                                           |
| ------- | ------------------------------ | -------------------------------------------------- |
| `PATCH` | `/api/v1/requests/{id}`        | `RequestDetails`                                   |
| `POST`  | `/api/v1/requests/{id}/accept` | `{requestId, purchaseOrderId, status, acceptedAt}` |
| `POST`  | `/api/v1/requests/{id}/reject` | `{requestId, status, rejectionReason, reviewedAt}` |

All response parsing and error mapping use the existing typed Axios/Zod infrastructure. No backend or database migrations were modified.

## Changed modules

- `src/ui/features/requests/pages/request-review-page.tsx`
- `src/ui/features/requests/review/request-decision-dialogs.tsx` (new)
- `src/ui/features/requests/review/review-decision.ts` (new)
- `src/ui/features/requests/review/request-items-editor.tsx`
- `src/ui/features/requests/review/request-review.css`
- `src/ui/query/po-query-keys.ts` (list-only invalidation key)
- `public/locales/en/common.json`
- `src/ui/features/requests/review/request-review-page.test.tsx`
- `src/ui/features/requests/review/review-decision.test.ts` (new)

No new dependencies, business screens, user accounts, template management, or export capabilities were added.
