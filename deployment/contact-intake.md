# Contact-page deployment

Run `start.ps1` as usual. Migration `0005_contact_intake` adds immutable contact snapshots, submission limits, and the `CONTACT_FORM` source. Existing orders and uploads are retained.

The header's **Contact Page** link opens `/order-request` in a new tab. The public form accepts a single PO PDF. The receipt confirms successful storage; staff review and acceptance happen in the application.

## Production access

The staff application currently has no built-in login. Before making the customer form public, restrict the staff page routes and all internal API routes through IIS authentication/authorization or an equivalent access gateway. The public allowlist is:

- `/order-request` and `/order-request/`
- `/api/v1/contact-form/options` (GET)
- `/api/v1/contact-submissions` (POST)
- Static assets required by the form: `/assets/*`, `/locales/*`, and `/favicon.ico`

There is no public contact-record or receipt lookup API. Requests, purchase orders, customer lookup, documents, Gmail, processing, exports, and reset routes must require staff access. Restrict the direct backend port to the loopback interface; the root launcher already binds to `127.0.0.1:5003`.

On IIS, install Windows Authentication and URL Authorization and configure the permitted staff users/groups at the site. Enable anonymous access only for the public allowlist. Configure these path exceptions in IIS/ApplicationHost.config if authentication sections are locked; do not disable authentication across the whole site. See Microsoft's [Windows Authentication](https://learn.microsoft.com/en-us/iis/configuration/system.webserver/security/authentication/windowsauthentication/) and [authorization rules](https://learn.microsoft.com/en-us/iis/configuration/system.webserver/security/authorization/add) references.

Preserve the external HTTPS host and scheme through the existing reverse proxy. Keep `APP_CORS_ORIGINS` limited to the approved HTTPS frontend origins. Keep ARR response caching disabled for API paths and honor `Cache-Control: no-store` on contact-bearing responses. Confirm anonymous callers receive 401/403 from the staff APIs before enabling intake.

Only after access isolation is verified, set:

```dotenv
APP_CONTACT_ENABLED=true
APP_CONTACT_GATEWAY_PROTECTED=true
APP_CONTACT_SUPPLIER_NAME="Henkel India Pvt. Ltd."
APP_CONTACT_MAX_SUBMISSIONS_PER_MINUTE=10
APP_CONTACT_PRIVACY_TEXT="I agree to the use of my contact details and purchase order to process this request."
```

Replace the supplier name and acknowledgement with the client's approved wording. The acknowledgement version derives from its text, and the exact statement, version, and timestamp are stored with each submission. Production intake returns 503 until `APP_CONTACT_GATEWAY_PROTECTED` is explicitly enabled. This setting acknowledges gateway configuration; it does not configure IIS or add authentication by itself.

AI processing and the background worker must also be enabled and configured. If either is unavailable, the public form presents an unavailable state rather than accepting requests that cannot be processed.

## Upload and abuse controls

`APP_DOCUMENT_MAX_UPLOAD_BYTES` controls the PDF limit (20 MB by default). The application additionally caps multipart bodies at that limit plus 64 KiB and validates PDF contents. Submission limits are enforced in MySQL, shared across app instances, and expire after a short window. A limit response is HTTP 429 with `Retry-After: 60`.

Apply connection/request limits at the gateway as well to protect multipart parsing and file-transfer resources. IIS provides [Dynamic IP Restrictions](https://learn.microsoft.com/en-us/iis/manage/configuring-security/using-dynamic-ip-restrictions). Configure trusted proxy forwarding so the backend sees the real client IP; never expose its port directly or trust arbitrary forwarded headers. Retain the client's chosen malware-scanning and document-retention policy for production uploads.

Clients generate an `Idempotency-Key` UUID and retain it while retrying an unchanged submission. Reusing a key with different details or PDF bytes returns 409. A new intentional submission uses a new key; duplicate PO numbers are still handled by the existing acceptance warning.

## Rollback

The pre-feature application is tagged `pre-contact-intake-2026-10-14` at commit `21290fa`. A local database and document snapshot was also saved outside Git before migration.

Reverting application code after contact records exist requires restoring the pre-feature database/document snapshot or retaining a compatible application version. The old build does not recognize `CONTACT_FORM`. The migration refuses to downgrade while contact documents exist, so provenance is not silently discarded. Back up production data before deployment; never restore the local development snapshot onto production.
