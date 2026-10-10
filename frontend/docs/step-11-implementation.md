# Frontend Step 11 — Demo Reset

## Implementation

- The **Demo data** action sits in the existing dark sidebar footer, beneath Gmail management. It does not create a new route or Settings page.
- One HeroUI v3 modal provides **Gmail data only** and **All demo data** scopes. The former preserves manual Requests/orders; both retain Gmail OAuth credentials and never modify original emails.
- The operator must explicitly type `RESET` before the destructive action is enabled. A scope change clears this confirmation. The backend receives `{ "scope": "gmail" | "all", "confirmation": "RESET" }` via the existing typed service.
- Submission cannot be repeated or dismissed while pending. On errors, the selected scope and confirmation remain available for a retry.
- Display meaningful feedback for backend `demo.busy` (HTTP 409), `demo.local_only` (HTTP 403), `demo.unavailable` (HTTP 503), and generic failures. No success is shown until a validated successful API response is received.
- Show actual backend record-deletion counts and source-file cleanup results. When file cleanup fails after a successful database commit, show a partial-completion warning, not a clean success.
- On confirmed success, invalidate Requests, Orders, Processing Issues, Documents, and Gmail status caches. Navigate back to `/requests` so deleted detail records are no longer open.
- The new modal follows independent Header/Body/Footer padding and full-width dividers; no global token or package changes were made.

## Backend limitations

- Reset is loopback-only in the backend, and the server rejects it while uploads, Gmail synchronization, or worker processing is active.
- Filesystem deletion happens after the database transaction; some files may remain on disk if cleanup fails. The backend reports that count.
- Gmail connections and Google mailbox messages remain untouched.
- Because this frontend step does not run against a live backend, integration must be verified locally.
