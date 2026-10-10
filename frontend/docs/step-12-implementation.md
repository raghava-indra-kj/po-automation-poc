# Frontend Step 12 — Release Hardening

## Baseline

Cumulative frontend Steps 1–11, taken directly from `po-automation-frontend-step-11.zip`.

## Changes made in Step 12

- Added the reusable, non-blocking `QueryRefreshNotice` component.
- Requests, Purchase Orders, and Processing Issues retain **previously loaded rows** if a later background refetch fails. A compact warning and working Retry control appear above the data. A first-load failure still shows the full error state. This prevents a transient network problem from unnecessarily displacing the current workspace.
- Added semantic styling for the refresh notice, preserving the existing theme tokens, dark shell, HeroUI tables, and component-padding architecture.
- Added a translation for the refresh warning.
- Added a focused component test for the warning and retry action.
- Added a route-level regression test for Requests → Request Review → confirmed PO acceptance → read-only Purchase Order Details, mocking the external APIs rather than sending requests to the backend.

No new npm dependencies, environment variables, backend APIs, database changes, dashboard components, or export functionality were introduced.

## Confirmed scope

- `/requests`: backend-sourced table, real totals, filters, search, pagination, upload and Gmail sync actions.
- `/requests/:requestId`: immersive two-pane review with PDF inline support, DOCX/XLSX download fallback, editing, warnings, save, accept/reject and dirty-navigation protection.
- `/purchase-orders`: accepted-order listing.
- `/purchase-orders/:orderId`: read-only confirmed order details and source links.
- `/processing-issues`: failed and retry-waiting jobs, attempt history, retry of FAILED only.
- Sidebar utilities: Gmail connection management and local-only demo reset.

## Explicit exclusions and limitations

- No login, export-generation UI, template management, analytics dashboard, fake user, or fake order data.
- The backend's Gmail OAuth callback currently returns JSON in the Google authorization tab rather than automatically redirecting to React; the UI refreshes Gmail connection state when the user returns.
- Only PDFs are rendered inline by the backend. DOCX/XLSX are downloaded for viewing elsewhere.
- Scanned PDF OCR/vision is not implemented by this frontend and requires backend support.
- A successful Gmail sync indicates message discovery/processing scheduling, not completion of all PO extraction.
