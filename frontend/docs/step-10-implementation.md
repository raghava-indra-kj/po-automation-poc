# Frontend Step 10 — Gmail Integration UI

## Implemented

- The existing application shell now shows **real Gmail status**, from `GET /api/v1/gmail/status`, in the top bar and the sidebar footer. It does not claim a connection when the backend is unavailable.
- The sidebar and top bar open one shared **HeroUI v3 Gmail management dialog**. The dialog includes connection details, reauthorization messaging, last run discovery counts, manual synchronization, and inline disconnect confirmation.
- **Connect/Reconnect** opens `/api/v1/gmail/connect` in a new browser tab. The backend's existing `/api/v1/gmail/callback` currently returns JSON instead of redirecting to React; this UX is described honestly in the dialog. The frontend refreshes connection status on focus/interval and offers a manual status check.
- The Requests page now has a **Sync Gmail** action beside **Upload PO**, enabled only when a connected Gmail account is reported.
- Manual sync invokes `POST /api/v1/gmail/sync`, shows `SUCCEEDED`, `PARTIAL`, `RUNNING` or errors without inventing completed document processing, and refreshes the Gmail status, Requests, processing issues, and document query caches.
- **Disconnect** requires an in-dialog confirmation, invokes `DELETE /api/v1/gmail/connection`, and preserves previously imported data.
- Source file and locale conventions, semantic color tokens, HeroUI 3, base infrastructure, and all preceding screens are preserved. No settings page, reset flow, or new backend endpoint is introduced.
- Gmail HTTP sync allows a 120-second timeout because the backend may traverse multiple result pages and retry temporary Gmail errors. All other HTTP timeouts remain unchanged.

## Constraints

- Backend Google OAuth client and token encryption settings must be configured for Gmail integration to work.
- A sync response reports **email discovery**, while the worker continues document download, identification and extraction asynchronously. Discovered counts are not confirmed PO counts.
- OAuth uses the backend's current response contract: on authorization completion the **backend tab displays JSON**. Users should close that tab and return to the React application. Changing that flow to redirect to React requires a separately approved backend change.
- Demo Reset intentionally belongs to Step 11.
- The frontend does not store, expose or submit Google OAuth client secrets or refresh tokens.
