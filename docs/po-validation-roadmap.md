# PO Validation — Roadmap

*Companion to [po-validation-plan.md](po-validation-plan.md). Last updated: 2026-10-30.*

**How to use this roadmap**

- Work one task at a time: plan the task → approve → build → review → tick it off.
- Each milestone ends in something that can be shown working.
- Tasks are listed in build order; a task may depend on the ones above it.

---

## Milestone 1 — Product master (backend)

*Goal: products and their discount slabs can be managed through the API.*

- [x] **1.1 Models** — `Product` and `ProductDiscountSlab` SQLAlchemy models in
  `infra/database/models/products.py`, registered in the models package.
- [x] **1.2 Migration** — Alembic migration creating `products` and `product_discount_slabs`
  with all constraints from the plan (§8.1–8.2).
- [x] **1.3 API contracts** — request/response schemas for product list, detail, create and update,
  including discount slab rows.
- [x] **1.4 Service** — create / read / update / delete; SKU uniqueness (trimmed, case-insensitive);
  slab validation (valid ranges, no overlap, 0–100%); slabs saved together with their product.
- [x] **1.5 Router** — `/api/v1/products` endpoints (list with search and paging, get, create, update,
  delete), registered in `api/router.py`.
- [x] **1.6 Tests** — model, migration, service validation and API tests.

## Milestone 2 — Product master (screens)

*Goal: products and their discount slabs can be managed in the app.*

- [x] **2.1 API client** — frontend contracts and client functions for the products API.
- [x] **2.2 Queries** — query keys and data hooks for list, detail, create, update and delete.
- [x] **2.3 Products list page** — table (SKU, name, unit, shipper size, list price), search,
  delete with confirmation.
- [x] **2.4 Product form** — create / edit product fields with a discount slab editor
  (add / edit / remove rows) and field-level validation messages.
- [x] **2.5 Navigation** — Products entry in the navigation rail and routes.
- [x] **2.6 Text** — UI strings in `locales/en/common.json`.
- [x] **2.7 Tests** — page and form tests.

## Milestone 3 — Line checks

*Goal: every request line shows its product, price and shipper-size status.*

- [x] **3.1 Model & migration** — `PoLineCheck` model and migration for `po_line_checks` (plan §8.3).
- [x] **3.2 Check rules** — pure function that takes a line and its product/slabs and returns the
  check result (product match → shipper size → discount slab → expected price → exact match).
- [x] **3.3 Check service** — run checks for a whole request and replace its `po_line_checks` rows.
- [x] **3.4 After extraction** — run checks when extraction moves a request to `PENDING_REVIEW`,
  in the same transaction.
- [x] **3.5 On review edits** — re-run checks after line items are saved on the review screen.
- [x] **3.6 Existing requests** — one-off command to check all current `PENDING_REVIEW` requests.
- [x] **3.7 Request API** — add check results to each line in the request detail response
  (additive change only).
- [x] **3.8 Review screen flags** — per-line status chips, expected price, suggested quantity,
  and a summary of blocking issues and warnings.
- [x] **3.9 Tests** — rule unit tests (slab boundaries, 36 → 24, below one shipper, exact match,
  not supplied, missing code) plus service, API and screen tests.

## Milestone 4 — Resolution workflow

*Goal: every flag can be resolved through recorded actions, and the history appears on the PO.*

- [x] **4.1 Model & migration** — `PoLineResolution` model and migration for `po_line_resolutions`
  (plan §8.4).
- [x] **4.2 Resolution API** — endpoint to apply an action to a line (with optional note):
  validates the action is allowed for the line's current issue, applies the change, logs old → new
  value, and re-runs checks.
- [x] **4.3 Edit guard** — on flagged lines, price, quantity and product code can change only
  through resolution actions.
- [x] **4.4 Accept rules** — Accept refused while blocking issues remain; untouched warnings are
  logged as `KEEP_AS_ORDERED` on Accept.
- [x] **4.5 Order API** — include resolution records in the purchase order detail response
  (via `source_request_id`).
- [x] **4.6 Review screen actions** — action buttons per flag, optional note, blocking-issue counter,
  Accept disabled until resolved.
- [x] **4.7 PO screen** — Resolutions section on the purchase order detail page.
- [x] **4.8 Tests** — each action per issue, edit guard, accept blocking, auto-logged warnings,
  API and screen tests.

## Milestone 5 — Customer emails

*Goal: customers receive the received, discrepancy and accepted/rejected emails in the PO thread.*

- [x] **5.1 Gmail send permission** — add the `gmail.send` scope and prompt reconnection when an
  existing connection lacks it.
- [x] **5.2 Model & migration** — `OutboundEmail` model and migration for `outbound_emails`
  (plan §8.5).
- [x] **5.3 Send client** — send a plain-text reply in the original Gmail thread.
- [x] **5.4 Templates** — received, discrepancy (flagged lines), accepted (with resolutions) and
  rejected (with reason).
- [x] **5.5 Sending & retries** — how emails are queued, sent and retried (decided when this task
  is planned).
- [x] **5.6 Triggers** — received after the document is identified as a PO; discrepancy after the
  first check when flags exist; accepted / rejected after the review decision. No email when there
  is no sender address.
- [x] **5.7 Tests** — triggers, one-email-per-kind rule, no-recipient case, send failures.

## Milestone 6 — Demo readiness

*Goal: the enhanced POC can be demonstrated end to end.*

- [x] **6.1 Demo reset** — confirm the existing demo reset clears checks, resolutions and emails
  (through cascades) while keeping products.
- [ ] **6.2 Demo products** — enter the demo catalogue products, shipper sizes and discount slabs
  through the Products screens. *Not done by request (2026-10-30): all data was removed and no demo
  data is to be prepared.*
- [ ] **6.3 Walkthrough** *(needs demo data; not done)* — run a full scenario: receive PO → received email → flags → discrepancy
  email → resolve → accept → accepted email → resolutions on the PO.

> Adjusting the demo PDFs so lines both match and mismatch is parked (plan §10) and would slot in
> before 6.3 if approved.

## Milestone 7 — Customer master and PO linking

*Goal: every PO request is linked to a customer and a delivery address, and new or unlinked ones are
flagged and resolved before acceptance. Design and decisions: plan §12.*

- [x] **7.1 Models & migration** — `customers` and `customer_addresses`; nullable customer and
  address links on `po_requests` and `purchase_orders`; request-level entries and the new issues and
  actions in `po_line_resolutions` (plan §12.4).
- [x] **7.2 Customer API** — list with search, get, create, update and delete, with addresses saved
  together with their customer; unique GSTIN and contact email; one default address; deleting a
  customer or address in use is refused.
- [x] **7.3 Customers screens** — list page, form with an address editor, navigation rail entry and
  UI strings.
- [x] **7.4 Matching** — rules for customer (GSTIN → sender email → exact name) and address (same
  normalized text, or the default address when the PO has none); run after extraction and on header
  saves while a link is missing; one-off command for requests already pending review.
- [x] **7.5 Request & order API** — linked customer and address, plus the `NEW_CUSTOMER` /
  `NEW_ADDRESS` flags, in request details; linked customer and address in purchase order details
  (additive changes only).
- [x] **7.6 Resolution actions** — link to a customer, create customer from PO (also adds the PO's
  ship-to as the default address), link to an address, add address from PO; each logged as a
  request-level resolution with an optional note.
- [x] **7.7 Accept rules** — acceptance refused while `NEW_CUSTOMER` or `NEW_ADDRESS` is open;
  the links are copied to the purchase order.
- [x] **7.8 Review & PO screens** — customer panel on the review screen with the flags, customer and
  address pickers and the create actions; customer and delivery address shown on the purchase order.
- [x] **7.9 Demo reset** — confirm requests and orders are cleared while customers and addresses are
  kept.
- [x] **7.10 Tests** — matching order and edge cases (duplicate names, missing GSTIN, no ship-to),
  manual links kept on re-match, each action, accept blocking, delete refusal, API and screen tests.

## Milestone 8 — Readiness on lists

*Goal: the Requests list shows which requests are ready to accept and which need action, using the
checks that already exist; screens use the new "exceptions" wording. Design: plan §13 (S1, S2).*

- [ ] **8.1 Readiness rules** — one place that turns line checks and customer links into exception
  counts (action required, advisory) and a readiness value for a request.
- [ ] **8.2 Requests API** — exception counts and readiness on each request in the list; a readiness
  filter (ready, action required, advisory) — additive changes only.
- [ ] **8.3 Requests list** — readiness column with coloured chips, readiness filter, empty states.
- [ ] **8.4 Wording** — review screen summary, flags and Accept hint use "Action required" and
  "Advisory" instead of issues.
- [ ] **8.5 Tests** — readiness rules for every combination, list filter, screen tests.

## Milestone 9 — Inventory

*Goal: every product has a weight and a stock position — on hand, reserved, available and next
arrival — and every stock change is recorded. Design: plan §13 (S3–S6).*

- [ ] **9.1 Models & migration** — `stock_levels`, `stock_movements`; `net_weight_kg` and
  `reorder_level` on `products`.
- [ ] **9.2 Stock service** — receive stock, adjust stock (with a note), set next arrival; every
  change writes a movement with the balances after it; on hand and reserved never go below zero.
- [ ] **9.3 Inventory API** — stock list with status (in stock, low, out), stock for one product with
  its movement history, receive and adjust endpoints.
- [ ] **9.4 Product master** — weight and reorder level in the product API and form.
- [ ] **9.5 Inventory screen** — navigation rail entry; list with on hand, reserved, available, next
  arrival and status; receive and adjust dialogs; movement history.
- [ ] **9.6 Products list** — stock status and available quantity columns; "Setup incomplete" when
  the weight is missing.
- [ ] **9.7 Demo reset** — confirm stock levels and movements are kept like other master data (to be
  decided: reset reserved stock when orders are cleared).
- [ ] **9.8 Tests** — movements and balances, negative-stock refusal, status rules, API and screen
  tests.

## Milestone 10 — Shipping decisions

*Goal: every accepted PO gets a shipping decision — one shipment, multiple shipments or hold —
with its reason; shipments reserve stock, can be dispatched and can be re-planned. Design: plan §13
(S7–S12, rules in §13.5).*

- [ ] **10.1 Models & migration** — `shipments`, `shipment_items`; shipping decision columns on
  `purchase_orders`; delivery rules on `customer_addresses`.
- [ ] **10.2 Delivery rules** — partial delivery allowed and max kg per delivery in the customer
  API and the address editor.
- [ ] **10.3 Decision rules** — pure planner implementing §13.5 with the reason text; vehicle
  capacity setting.
- [ ] **10.4 Preview** — shipping preview (decision, reason, planned shipments) in request details,
  computed from saved lines without storing anything.
- [ ] **10.5 Accept** — fix the plan on Accept: create shipments, reserve stock for shipments going
  out now, store the decision; optional reviewer choice (ship available now / hold until complete),
  recorded as a reviewer decision.
- [ ] **10.6 Dispatch & re-plan** — mark a planned shipment dispatched (stock leaves on hand and
  reserved); re-plan held orders and backorders after stock arrives.
- [ ] **10.7 Review screen** — shipping preview panel with the decision, reason and shipment split;
  the override choice next to Accept.
- [ ] **10.8 PO screen & lists** — Shipments section on the purchase order with dispatch and re-plan
  actions; shipping outlook on the Requests list and shipping status on the Purchase Orders list.
- [ ] **10.9 Tests** — every rule (in stock, short with and without partial delivery, over capacity,
  dock limit, missing weight), reservation and dispatch balances, override, re-plan, API and screen
  tests.

## Milestone 11 — Invoicing

*Goal: a GST invoice is raised for each dispatched shipment. Design: plan §13 (S13); tax and
numbering details are confirmed before 11.1 starts.*

- [ ] **11.1 Decisions** — invoice numbering, CGST + SGST versus IGST rule, what the invoice shows,
  whether it is emailed to the customer.
- [ ] **11.2 Company profile** — seller name, GSTIN, address and state, with a settings screen.
- [ ] **11.3 Models & migration** — `company_profile`, `invoices`, `invoice_lines`.
- [ ] **11.4 Invoice creation** — invoice from a dispatched shipment: shipped quantities at accepted
  prices, tax split, totals, sequential number.
- [ ] **11.5 Invoice document** — printable PDF.
- [ ] **11.6 Screens** — invoices on the purchase order and an Invoices list.
- [ ] **11.7 Tests** — totals and tax split, numbering, one invoice per shipment.

> Later, after demo feedback: combining shipments of different customers in the same region and
> dispatch window (consolidation).
