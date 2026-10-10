# Frontend Step 12 — Final Verification and Windows Release Checklist

## Verification performed in this environment

These checks were actually executed against the cumulative Step 12 source:

| Check                              | Result                          | Scope                                                                                                        |
| ---------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| TypeScript/TSX parsing             | PASS                            | 132 files, using locally available TypeScript 5.8.3 parser (not the project TypeScript 6 typechecker)        |
| Local import resolution            | PASS                            | 621 imports, including TS aliases and relative files                                                         |
| Static translation references      | PASS                            | 359 literal translation references                                                                           |
| CSS parse                          | PASS                            | 12 CSS files with no top-level parse errors                                                                  |
| Backend wire-field comparison      | PASS                            | 18 top-level Pydantic / Zod response models checked against the available backend snapshot                   |
| Transpiled helper smoke assertions | PASS                            | 9 checks for order and processing URL filters and pagination                                                 |
| Chromium CSS layout smoke          | PASS                            | 9 viewport states, including 1440/1280/1024/800/375 desktop-shell widths and 1440/1024/800/375 review widths |
| ZIP integrity and fresh extraction | To be recorded during packaging | Complete cumulative ZIP                                                                                      |

The Chromium verification used **representative static HTML and the actual CSS**. It does **not** prove that the React/HeroUI application renders correctly. The contract comparison used the Python backend checkpoint available in this conversation, not a live instance on the user's computer.

## Checks that could not run here

- `pnpm install --frozen-lockfile`: Node 24 and dependencies unavailable; npm registry DNS resolution failed.
- `pnpm typecheck`: package-installed TypeScript 6 and frontend type dependencies unavailable.
- `pnpm lint`: Oxlint unavailable.
- `pnpm format:check`: Prettier unavailable.
- `pnpm test:run`: Vitest and React dependencies unavailable; added tests are not yet executed.
- `pnpm build`: Vite and its dependencies unavailable.
- Actual browser review of rendered React + HeroUI: unavailable without the running application.
- Live API, MySQL, Gmail OAuth, AI provider or document-extraction verification: no live backend/services were contacted.

## Windows installation

Extract `po-automation-frontend-final.zip` over `D:\Projects\pocs\po-automation\`, preserving the existing `frontend\env\.env` file. Run commands **from the `frontend` directory** with Node 24.21+ and pnpm:

```powershell
cd D:\Projects\pocs\po-automation\frontend
pnpm install --frozen-lockfile
pnpm format
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test:run
pnpm build
pnpm dev
```

If any check fails, fix its output before presenting the demo. `pnpm format` modifies files; review those changes before committing.

## Backend and environment readiness

Set `frontend/env/.env`:

```dotenv
VITE_API_BASE_URL=http://127.0.0.1:8000/api/v1
```

Make sure the backend allows the frontend development origin. The backend example setting is:

```dotenv
APP_CORS_ORIGINS=["http://localhost:5173","http://127.0.0.1:5173"]
```

Run the FastAPI backend and Alembic migrations before API testing. Keep AI keys, MySQL credentials, Gmail OAuth client secret, and token encryption keys **only in backend configuration**. Never place secrets in `VITE_` variables. Real Gmail OAuth requires configured Google Cloud credentials and a matching redirect URI.

## End-to-end client demonstration checklist

### Requests and manual upload

- [ ] Open Requests; verify real totals, search, source/status filters, pagination and loading/empty/error states.
- [ ] Upload a valid text-based PDF, DOCX and XLSX separately. Confirm each accepted upload receives a real document ID and status checks follow the backend job.
- [ ] Upload a non-PO document. Verify classification ends as NOT_PO and no business Request is displayed.
- [ ] Induce a technical identification/extraction failure with controlled test setup. Verify it is an Issue, not misclassified as NOT_PO.
- [ ] Verify a background list refresh error retains previously fetched rows, shows a warning and allows Retry.

### Review and acceptance

- [ ] Open a real identified Request. Verify PDF inline preview and DOCX/XLSX download behavior.
- [ ] Confirm all 22 header and 10 per-line-item fields, warnings and nullable values.
- [ ] Modify one header field; Save Changes and reload to confirm persistence.
- [ ] Add/edit/delete draft line items; ensure complete replacement list is saved.
- [ ] Attempt navigation with unsaved edits; verify confirmation and cancel work.
- [ ] Accept with valid values and verify the real Purchase Order ID and read-only snapshot.
- [ ] Reject a different Request with a mandatory reason; verify it creates no Purchase Order.

### Purchase Orders, issues, Gmail and reset

- [ ] Verify confirmed PO list search/pagination and read-only details, totals and source links.
- [ ] Open Processing Issues, view attempt history and retry FAILED jobs only.
- [ ] Connect Gmail using configured Google credentials. The backend callback displays a JSON summary in the authorization tab; return to React and verify status refresh.
- [ ] Sync Gmail; check the message discovery result separately from asynchronous PO extraction completion.
- [ ] Disconnect Gmail; verify imported business records remain.
- [ ] Reset Gmail-only data; verify manual records and Gmail connection remain.
- [ ] Reset all demo data with disposable records; verify business data is cleared and Gmail mailboxes are untouched.

### Layout and accessibility

- [ ] Inspect actual rendered React UI at 1440, 1280, 1024, 800 and 375 px.
- [ ] Check dark app-bar shadow, restrained sidebar gradient, HeroUI table appearance, typography and spacing against approved references.
- [ ] Check edge-to-edge dividers and independently padded card header/body/footer at every detail section.
- [ ] Verify two-pane independent scrolling on desktop and stacked review layout on small screens.
- [ ] Verify keyboard focus, dialog close/cancel, responsive sidebar, long filenames, narrow tables and horizontal overflow.
- [ ] Check light/dark semantic token compatibility as configured by the app.

## Release status

The cumulative frontend is packaged and source-level checks passed. It is **not yet certified as a live, end-to-end verified client demo** until the Windows commands and manual checks above succeed.
