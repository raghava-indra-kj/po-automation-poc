# Stabilization — Roadmap

*Companion to [po-validation-roadmap.md](po-validation-roadmap.md) and
[database-schema.md](database-schema.md). Last updated: 2026-10-31.*

This roadmap turns what is built today (intake, review, line checks, resolutions, customer emails,
customer master) into a stable version 1 whose schema later features only add to. It contains no
shipping, stock or invoicing work.

**How to use this roadmap**

- Work one task at a time: plan the task → approve → build → review → tick it off.
- Each milestone ends in something that can be shown working.
- Tasks are listed in build order; a task may depend on the ones above it.
- No demo data is created at any step.

---

## What "stable" means

When every milestone below is done, these hold for every accepted purchase order:

| # | Guarantee | Enforced by |
|---|---|---|
| G1 | Every order line is linked to an existing product | `purchase_order_items.product_id` NOT NULL, foreign key RESTRICT |
| G2 | A product used by an order cannot be deleted | Foreign key RESTRICT + a clear 409 from the products API |
| G3 | Every order has a customer and a ship-to address | `purchase_orders.customer_id` and `ship_to_address_id` NOT NULL |
| G4 | Every order line has a unit price | `purchase_order_items.unit_price` NOT NULL |
| G5 | Accept decides on the current product master, not on old check results | Line checks re-run inside the Accept transaction |
| G6 | Flags on requests waiting for review follow product master changes | Re-check on product create, edit and delete |

And for the schema:

| # | Guarantee |
|---|---|
| G7 | Later features only add tables and columns; nothing built in this roadmap has to be reworked |

## Rules for every later migration

These keep G7 true after this roadmap is finished.

1. **Add, don't change.** New tables and new columns only; no renames, no type changes, no dropped
   columns on existing tables.
2. **New columns on existing tables** are either nullable or have a server default. A NOT NULL
   column without a default comes with a one-off backfill command (the pattern used for line
   checks and customer links).
3. **Documents keep snapshots.** A row that represents a document (an order, later a shipment or an
   invoice) copies the names, addresses and prices it shows, so editing master data never changes
   history.
4. **Links to master data use RESTRICT**, and the service returns a 409 with a clear message
   before the database refuses.
5. **New status values** extend the existing `CHECK` lists; existing values keep their meaning.

---

## Milestone S1 — Version 1 schema document

*Goal: one document that describes exactly the version 1 schema and is the reference for the
milestones below.*

- [x] **S1.1 Rewrite the schema document** — [database-schema.md](database-schema.md) describes
  the 19 version 1 tables only. The 4 column changes from S2 are marked **Changed**. The
  planned shipping and invoicing tables stay documented in
  [order-fulfilment-schema.md](order-fulfilment-schema.md) and are removed from this document, along
  with the proposed `product_units` table and the proposed unit columns on `po_line_checks` and
  `po_line_resolutions`.
- [x] **S1.2 Record the rules** — the "What stable means" guarantees and the migration rules
  above are added to the schema document.
- [x] **S1.3 Record the unit policy** — plan decision: in version 1 a PO quantity is read in the
  product's own unit (`products.uom`); the PO line keeps the customer's `uom` text for display only.
  Unit conversion is deferred and, if added later, follows the migration rules (existing lines get
  factor 1).

*Done when: the schema document lists exactly the tables and columns that exist after S2, and the
plan records the unit policy.*

## Milestone S2 — Order lines linked to products (schema)

*Goal: the database itself guarantees G1, G3 and G4.*

- [x] **S2.1 Models** — in `infra/database/models/orders.py`:
  - `PurchaseOrderItem.product_id`: `BIGINT UNSIGNED NOT NULL`, foreign key → `products.id`
    `ON DELETE RESTRICT`, indexed.
  - `PurchaseOrderItem.unit_price`: NOT NULL.
  - `PurchaseOrder.customer_id` and `PurchaseOrder.ship_to_address_id`: NOT NULL (foreign keys
    unchanged, RESTRICT).
  - `po_request_items` keeps `unit_price` nullable; only the shared item columns on the order side
    are tightened.
- [x] **S2.2 Migration `0011`** — Alembic migration with upgrade and downgrade:
  - First checks existing orders and stops with a clear error naming each order and line that
    cannot be completed (no matched product, no price, no customer or no address) instead of
    guessing. The check runs before any change, because MySQL cannot roll back schema changes.
  - Then adds `product_id` as nullable, fills it for existing order lines from the matched line
    check of the same line on the source request, makes it NOT NULL and adds the foreign key and
    index.
  - Downgrade removes the column and makes the other columns nullable again.
  - The local database has no orders, so the fill step runs on an empty table today; it exists so
    the migration is safe on any copy that has data.
- [x] **S2.3 Accept writes the link** — `accept_request` in `features/orders/service.py` sets
  `product_id` on each new order line from that line's check result (`po_line_checks.product_id`).
- [x] **S2.4 Tests** —
  - Schema and migration tests: new column, foreign key, index, NOT NULL columns, head revision
    `0011`, upgrade → downgrade → upgrade.
  - Accept test: each order line has the product of its line check.
  - Migration fill: an existing order line gets its product; an order line that cannot be filled
    stops the migration with the named error.
  - Existing tests that create order lines directly (for example `tests/test_demo_reset.py`) set a
    product.

*Done when: the migration runs on the local database, accepted orders carry product links, and the
backend suite passes.*

## Milestone S3 — Accept uses current checks

*Goal: G5 — a request cannot be accepted on check results that no longer match the product master.*

- [x] **S3.1 Re-check on Accept** — `accept_request` re-runs `refresh_line_checks` for the
  request inside its own transaction, after the required-field validation and before counting
  blocking issues. The product links in S2.3 come from these fresh results. When blocking issues
  remain, the refusal is raised after the transaction ends, so the fresh checks are saved (and
  nothing else is written); the order creation moved to `_confirm_order`.
- [x] **S3.2 Kept decisions survive** — confirm that issues already resolved with a "keep" action
  (keep customer price, keep as ordered) stay resolved after the re-check, because they are matched
  on the line's current value, not on the old check row.
- [x] **S3.3 Error response** — when the re-check finds new blocking issues, Accept returns the
  existing 422 `requests.unresolved_issues` with the new count. The review screen did not reload
  the request after this error, so it now reloads it and the new flags appear next to the error.
- [x] **S3.4 Tests** —
  - Product deleted after the request was checked → Accept refused with `NOT_SUPPLIED`.
  - List price or slab changed after the check → Accept refused with `PRICE_MISMATCH`.
  - Product created after the request arrived → Accept succeeds and links the new product.
  - Kept customer price and kept quantity remain resolved after the re-check.
  - Nothing is written (no order, no resolutions, no emails) when Accept is refused.

*Done when: every stale case above is refused or accepted correctly, with tests.*

## Milestone S4 — Product changes keep requests in sync

*Goal: G2 and G6 — the review screen never shows flags based on an old product master, and products
in use cannot disappear.*

- [x] **S4.1 Re-check waiting requests** — `refresh_pending_line_checks` in
  `features/line_checks/service.py` re-runs line checks for requests in `PENDING_REVIEW` that have a
  line whose product code matches a given SKU (same matching as the checks: case-insensitive,
  trimmed). It mirrors `link_pending_requests` in the customer master, locks the requests it
  re-checks, and flushes the caller's changes first (sessions do not autoflush).
- [x] **S4.2 Call it from the products service** — `create_product`, `update_product` (with both
  the old and the new SKU when the SKU changes) and `delete_product` call it in the same
  transaction as the product change.
- [x] **S4.3 Refuse deleting a product in use** — `delete_product` returns
  409 `products.in_use` ("A product used by a purchase order cannot be deleted.") when any order line
  references it. Products used only by requests waiting for review can still be deleted; their lines
  become *Not supplied* through S4.2.
- [x] **S4.4 Products screen** — the delete dialog already shows the API's message for 4xx errors,
  so the 409 text appears without a code or locale change; a screen test covers it.
- [x] **S4.5 Tests** —
  - New product → a waiting request's *Not supplied* line becomes matched.
  - Price or slab edit → a waiting request's price flag updates.
  - SKU renamed → lines with the old code become *Not supplied*; lines with the new code match.
  - Delete of a product only used by waiting requests → allowed, lines become *Not supplied*.
  - Delete of a product used by an order → 409 `products.in_use`, product unchanged.
  - Accepted and rejected requests are never re-checked.
  - Screen test for the in-use message.
  - Plan decision 11 and the old "master changes keep saved results" test are updated to the
    new behaviour.

*Done when: product create, edit and delete keep waiting requests correct, and products in use are
protected.*

## Milestone S5 — Verify and sign off

*Goal: version 1 is verified end to end and documented as the base for later features.*

- [x] **S5.1 Full checks** — backend: `uv run pytest`, `ruff check`, `ruff format --check`.
  Frontend: `pnpm typecheck`, `pnpm lint`, `prettier --check`, `pnpm test`.
  Results on 2026-10-31: backend 407 passed, 1 skipped (the live MySQL migration test, which
  also passed separately on a temporary `_test` database); frontend 336 passed; lint has warnings
  only. Formatting drift already committed in 3 backend and 10 frontend files was reformatted
  (whitespace and wrapping only) so both format checks pass.
- [x] **S5.2 Local database** — upgrade the local database to `0011`. No data is created.
- [x] **S5.3 Demo reset** — confirm the demo reset still clears requests, orders, checks,
  resolutions and emails, and keeps products and customers (order lines no longer block anything
  because products are not deleted by the reset).
- [x] **S5.4 Documents** — tick this roadmap; mark the schema document as version 1 (final); note in
  [po-validation-plan.md](po-validation-plan.md) that version 1 is stable and that later features
  follow the migration rules.
- [x] **S5.5 Commit** — S1–S5 committed together in one commit, as agreed, and pushed.

*Done when: all checks pass, the local database is on `0011`, and the documents say version 1 is
final.*

---

## Milestone S6 — Master data alignment

*Goal: customer addresses and PO lines hold the same kind of data as the master records they are
matched against, so matching is reliable and no line is silently read in the wrong unit. Found by
comparing every request, order, customer and product field (2026-10-31). Everything here only adds
to the version 1 schema (migration rules above).*

**Findings this milestone answers**

| Area | Master data | Requests and orders | Problem |
|---|---|---|---|
| Ship-to address | `name`, `address`, `city`, `region`, `postal_code` | `ship_to_name` + `ship_to_address` (one text block) | Matching compares the PO's full text with the master `address` only, so splitting city, state and PIN into their own fields makes every PO flag *New address*; addresses created from POs leave those fields empty |
| Unit | `products.uom` | `uom` (customer's text) | Never checked: "2 CS" is read as 2 product units with no warning |
| HSN and GST rate | — | `hsn_code`, `tax_rate` (customer's values) | Needed by invoicing; added to products in that milestone, not here |
| Code, description, quantity, price | `sku`, `name`, shipper size, list price and slabs | `product_code`, `description`, `quantity`, `unit_price` | Already checked or kept as the customer's text; no change |

**A — Customer address matches the PO's shape**

- [x] **S6.1 Address form** — the address card shows only **Location name** and **Address** (the
  full address as printed on purchase orders), with the hint "Full address as it appears on purchase
  orders". City, State and PIN code leave the form.
- [x] **S6.2 Keep the API and columns** — `city`, `region` and `postal_code` stay in the database
  and the customer API (nullable, no longer edited), so nothing breaks and the columns are there if
  needed later. Existing values are kept, not cleared.
- [x] **S6.3 Layout and text** — Location name first, Address across the full width; remove the
  city, state and PIN labels and placeholders that are no longer used.
- [x] **S6.4 Tests** — customer form tests for the two fields and the hint; the saved address sends
  null city, state and PIN for new addresses and keeps existing values on edit.

**B — Unit check (warning)**

- [x] **S6.5 Schema** — migration `0012`: `po_line_checks.unit_status` (`MATCH` / `MISMATCH` /
  `NOT_CHECKED`, default `NOT_CHECKED`); `UNIT_MISMATCH` added to the allowed issues of
  `po_line_resolutions`. Additive only, with downgrade.
- [x] **S6.6 Rule** — a matched line whose unit is filled in and differs from the product's unit
  (ignoring case and spaces) gets the warning **Unit differs**. An empty unit is not flagged. No
  synonym list and no conversion: "Pcs" and "pieces" are flagged and the reviewer keeps them.
- [x] **S6.7 Resolution** — the reviewer chooses **Keep as ordered** (the quantity is already in our
  unit), **Remove line**, or corrects the line; a line flagged only for its unit stays editable
  (product code, quantity and price), and changing the quantity asks for the keep decision again.
  Like the shipper warnings it does not block Accept, and an untouched warning is recorded as kept on
  Accept.
- [x] **S6.8 Screens and email** — the flag on the review screen and line details, and the line in
  the customer discrepancy email.
- [x] **S6.9 Tests** — rule cases (same unit, different case, different unit, empty unit, unmatched
  product), migration, resolution, Accept, screen and email tests.

**Close-out**

- [x] **S6.10 Documents** — schema document (address field use, `unit_status`, `UNIT_MISMATCH`),
  plan decision 7 (units) and flag tables; tick this milestone.
- [x] **S6.11 Verify and commit** — full backend and frontend checks as in S5.1, local database on
  `0012` (no data created); one commit together with the pending product and customer dialog
  updates, then push.

*Done when: customer addresses are entered as Location name and full Address, PO lines with a
different unit show the Unit differs warning, all checks pass and the work is pushed.*

---

## API and screen impact (whole roadmap)

| Change | Kind |
|---|---|
| `DELETE /api/v1/products/{id}` can return 409 `products.in_use` | New error response |
| `POST` accept can return 422 `requests.unresolved_issues` in stale cases that passed before | Existing error, new cases |
| Request flags may change after a product is created, edited or deleted | Behaviour |
| Response bodies | Unchanged |
| S6: line checks gain `unitStatus` and the issue `UNIT_MISMATCH` | Additive response field and value |

## Not in this roadmap

| Item | Status |
|---|---|
| Shipping decisions, stock and invoicing | Separate roadmaps, after version 1 is signed off |
| HSN code and GST rate on products | Invoicing milestone; invoices take them from the product master |
| City, state and PIN as separate address data | Not captured (S6.2 keeps the columns); revisit if area grouping or PIN filters are needed |
| Unit conversion (`product_units`) | Deferred; see S1.3 |
| PO header totals (subtotal, tax, grand total) after a resolution changes a line | By design: resolutions recalculate the line amount only; header totals stay as the customer sent them |
| Readiness indicators on the Requests list (old Milestone 8) | Unchanged; can follow version 1 |
| Demo products and walkthrough (old 6.2, 6.3) | On hold until you prepare data |
