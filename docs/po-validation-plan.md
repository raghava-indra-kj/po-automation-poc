# PO Validation — Feature Plan & Database Schema

*Status: agreed scope, not yet implemented. Last updated: 2026-10-30.*

This document records what the next POC version will build, the decisions behind it, the final
database schema, and the order in which it will be built. It is the single reference for this work.

---

## 1. Purpose

After the 15 Oct 2026 POC demo, the customer asked that incoming purchase orders be **validated
against master data**, not just collected and extracted. This plan covers a **minimal,
easy-to-understand** version of that:

1. Keep a product master with prices, quantity-based discounts and shipper sizes.
2. Flag PO lines whose price does not match our price after discount.
3. Flag PO lines whose quantity is not in full shippers.
4. Flag PO lines for products we do not supply.
5. Let a reviewer resolve every flag with recorded actions before the PO is accepted.
6. Email the customer at each stage (received, discrepancies, accepted/rejected).

**Inputs:** *Meeting Summary – Purchase Order (PO) POC Demo – Henkel.docx* and
*PO_Cost_Verification_Masters_v3.xlsx* (AI-generated dummy data, used only as a reference — far more
than a minimal POC needs).

---

## 2. Final decisions

| # | Topic | Decision |
|---|---|---|
| 1 | Product data | Managed through **create / edit / delete screens** for products and their discount slabs. No seed script. |
| 2 | Discounts | **Quantity slabs per product** (from qty → to qty → %). Same for every customer. |
| 3 | Price | One current **list price per product** (stored on the product). No price validity dates. |
| 4 | Price check | **Exact match** (to the paisa) between the PO unit price and our expected unit price. Flagged in both directions. |
| 5 | Shipper size | **Flag only** and show the rounded-down quantity. The system never changes a value on its own; the reviewer applies it. |
| 6 | Not supplied | A line whose product code is not in the product master is flagged. Matching is by **exact code** (trimmed, case-insensitive); no description matching. |
| 7 | Units | The PO quantity is assumed to be in the product's unit. No UoM conversion table. |
| 8 | Customers | No customer table (discounts are the same for everyone). |
| 9 | Blocking | Price and product issues **block** acceptance; shipper-size issues are **warnings** (see §5). |
| 10 | Resolution | Reviewer resolves flags only through fixed actions; every action is logged with an optional **note**. |
| 11 | Re-checks | Checks re-run whenever a line is edited. Changing master data does not update existing results. |
| 12 | Existing POs | `PENDING_REVIEW` requests are checked; `ACCEPTED` / `REJECTED` are left untouched. |
| 13 | Excel export | No change for now. |
| 14 | Customer emails | Three automatic emails in the same Gmail thread to the PO's sender (see §7). |
| 15 | Existing tables | **No columns removed or changed.** All new data lives in new tables. |

---

## 3. Line checks

Each request line is checked in this order. The result is stored in `po_line_checks`.

1. **Product match** — `product_code` vs `products.sku` (trimmed, case-insensitive).
   - Match → `MATCHED`
   - Code present but not found → `NOT_SUPPLIED`
   - Code missing → `MISSING_CODE`
   - If not matched, steps 2–3 are skipped (`NOT_CHECKED`).
2. **Shipper size** — using the line's current quantity:
   - Multiple of `shipper_size` → `FULL_SHIPPERS`
   - At least one shipper but not a multiple → `NOT_FULL_SHIPPERS`, with `suggested_quantity` rounded down (e.g. 36 → 24 for shipper size 24)
   - Less than one shipper → `BELOW_ONE_SHIPPER`
   - Quantity missing → `NOT_CHECKED`
3. **Price** —
   - Discount % = the slab whose range contains the line's current quantity (0% if none).
   - Expected unit price = `list_price × (1 − discount_pct / 100)`, rounded to 2 decimals.
   - PO unit price equals expected → `MATCH`; differs → `MISMATCH`; missing → `MISSING_PO_PRICE`.

**When checks run:** after extraction, and again whenever the reviewer edits a line or takes a
resolution action.

> Note: applying a rounded quantity re-runs the check, and the discount slab follows the new quantity.
> For example 96 → 72 can move the line to a lower slab and turn the price into `MISMATCH`.

---

## 4. Flags at a glance

| Flag | Source column | Blocks acceptance? |
|---|---|---|
| `NOT_SUPPLIED` | `product_match_status` | Yes |
| `MISSING_CODE` | `product_match_status` | Yes |
| `MISMATCH` (price) | `price_status` | Yes |
| `MISSING_PO_PRICE` | `price_status` | Yes |
| `NOT_FULL_SHIPPERS` | `quantity_status` | No — warning |
| `BELOW_ONE_SHIPPER` | `quantity_status` | No — warning |

Price mismatches block because the customer stated that pricing mismatches stop processing.

---

## 5. Resolution strategy

Every flag offers **fixed actions**. Each action writes a row to `po_line_resolutions` (issue, action,
old → new value, optional note). Accept is enabled only when no blocking issue remains.

| Issue | Actions available |
|---|---|
| Price `MISMATCH` | **Use our price** · **Keep customer price** · **Remove line** |
| `MISSING_PO_PRICE` | **Use our price** · **Remove line** |
| `NOT_SUPPLIED` | **Map to a product** (pick from the master; checks re-run) · **Remove line** |
| `MISSING_CODE` | **Map to a product** · **Remove line** |
| `NOT_FULL_SHIPPERS` | **Apply rounded quantity** · **Keep as ordered** |
| `BELOW_ONE_SHIPPER` | **Round up to one shipper** · **Keep as ordered** · **Remove line** |
| Any blocking issue | **Reject the whole PO** (existing action; rejection reason stays required) |

**Rules**

- A **note** field is available on every action and is always optional.
- On flagged lines, price, quantity and product code change **only** through these actions.
- Lines without flags can still be edited as today; edits re-run the checks.
- Warnings left untouched are logged automatically as `KEEP_AS_ORDERED` when the PO is accepted.
- **Remove line** deletes the request line; its resolution record remains (it stores `line_number`).

**From request to purchase order**

1. Reviewer works through the flags on the review screen (counter shows blocking issues left).
2. On Accept, the purchase order is created from the resolved request exactly as today.
3. The PO screen shows a **Resolutions** section read through `purchase_orders.source_request_id`.
4. The accepted/rejected customer email is built from the same resolution records.

The app has no login, so resolution records capture *what* and *when*, not *who*.

---

## 6. Product master screens

- **Products list** — SKU, name, unit, shipper size, list price; search; create / edit / delete.
- **Product detail / form** — product fields plus its discount slabs (add / edit / remove rows).
- Validation: unique SKU; shipper size ≥ 1; list price ≥ 0; slab ranges valid and non-overlapping;
  discount 0–100%.

---

## 7. Customer emails

| # | Email | Sent when |
|---|---|---|
| 1 | **Received** — "We have received your purchase order." | The document is identified as a PO |
| 2 | **Discrepancy** — lists flagged lines | Automatically after the first check, only if there are flags |
| 3 | **Accepted** / **Rejected** — includes resolutions or the rejection reason | After human review |

- Sent from the connected Gmail account, replying in the original thread, to the PO's `sender_email`.
- Manual uploads without a sender email get no emails.
- Customer replies are not parsed automatically; a person handles them.
- Requires adding the `gmail.send` scope (current scope is `gmail.readonly`) and reconnecting the
  Gmail account once.

---

## 8. Database schema

Conventions follow `backend/src/po_automation/infra/database/base.py`: unsigned BIGINT `id`,
`DATETIME(6)` UTC timestamps, InnoDB, `CHECK` constraints for status values, price
`DECIMAL(18,4)`, quantity `DECIMAL(18,3)`.

**Existing tables are not changed.**

### 8.1 `products`

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK, auto-increment |
| `sku` | VARCHAR(100) | No | Unique; matched against PO line `product_code` |
| `name` | VARCHAR(255) | No | |
| `uom` | VARCHAR(40) | No | e.g. Bottle, Kg |
| `shipper_size` | INT UNSIGNED | No | `CHECK (shipper_size >= 1)` |
| `list_price` | DECIMAL(18,4) | No | `CHECK (list_price >= 0)`, INR |
| `created_at`, `updated_at` | DATETIME(6) | No | |

### 8.2 `product_discount_slabs`

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `product_id` | BIGINT UNSIGNED | No | FK → `products.id`, ON DELETE CASCADE |
| `min_quantity` | DECIMAL(18,3) | No | `CHECK (min_quantity > 0)`, inclusive |
| `max_quantity` | DECIMAL(18,3) | Yes | Inclusive; null = "and above"; `CHECK (max_quantity IS NULL OR max_quantity >= min_quantity)` |
| `discount_pct` | DECIMAL(5,2) | No | `CHECK (discount_pct BETWEEN 0 AND 100)` |
| `created_at`, `updated_at` | DATETIME(6) | No | |

- Unique (`product_id`, `min_quantity`).
- Non-overlapping ranges per product are enforced by the application when slabs are saved.
- A quantity in no slab gets 0% discount.

Example — LOCTITE 243, list price ₹850:

| min | max | % |
|---|---|---|
| 1 | 47 | 0 |
| 48 | 95 | 5 |
| 96 | — | 10 |

### 8.3 `po_line_checks`

One row per request line; replaced on every re-check.

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `request_item_id` | BIGINT UNSIGNED | No | FK → `po_request_items.id`, unique, ON DELETE CASCADE |
| `product_id` | BIGINT UNSIGNED | Yes | FK → `products.id`, ON DELETE SET NULL |
| `product_match_status` | VARCHAR(24) | No | `MATCHED` / `NOT_SUPPLIED` / `MISSING_CODE` |
| `list_price` | DECIMAL(18,4) | Yes | Snapshot at check time |
| `discount_pct` | DECIMAL(5,2) | Yes | From the slab matched on current quantity |
| `expected_unit_price` | DECIMAL(18,4) | Yes | `list_price × (1 − discount_pct/100)`, 2 dp |
| `price_status` | VARCHAR(24) | No | `MATCH` / `MISMATCH` / `MISSING_PO_PRICE` / `NOT_CHECKED` |
| `shipper_size` | INT UNSIGNED | Yes | Snapshot at check time |
| `suggested_quantity` | DECIMAL(18,3) | Yes | Rounded-down full-shipper quantity |
| `quantity_status` | VARCHAR(24) | No | `FULL_SHIPPERS` / `NOT_FULL_SHIPPERS` / `BELOW_ONE_SHIPPER` / `NOT_CHECKED` |
| `checked_at` | DATETIME(6) | No | |

### 8.4 `po_line_resolutions`

Append-only log of reviewer actions.

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `request_id` | BIGINT UNSIGNED | No | FK → `po_requests.id`, ON DELETE CASCADE |
| `line_number` | INT UNSIGNED | No | Copied so the record survives line removal |
| `issue` | VARCHAR(32) | No | `PRICE_MISMATCH` / `MISSING_PO_PRICE` / `NOT_SUPPLIED` / `MISSING_CODE` / `NOT_FULL_SHIPPERS` / `BELOW_ONE_SHIPPER` |
| `action` | VARCHAR(32) | No | `USE_OUR_PRICE` / `KEEP_CUSTOMER_PRICE` / `MAP_PRODUCT` / `REMOVE_LINE` / `APPLY_ROUNDED_QTY` / `ROUND_UP_TO_ONE_SHIPPER` / `KEEP_AS_ORDERED` |
| `field` | VARCHAR(24) | Yes | `unit_price` / `quantity` / `product_code` |
| `old_value` | VARCHAR(255) | Yes | Text (price, quantity or code) |
| `new_value` | VARCHAR(255) | Yes | |
| `note` | TEXT | Yes | Optional free text |
| `created_at` | DATETIME(6) | No | When the action was taken |

- Index (`request_id`, `line_number`).

### 8.5 `outbound_emails`

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `request_id` | BIGINT UNSIGNED | No | FK → `po_requests.id`, ON DELETE CASCADE |
| `kind` | VARCHAR(16) | No | `RECEIVED` / `DISCREPANCY` / `ACCEPTED` / `REJECTED` |
| `recipient` | VARCHAR(320) | No | The request's `sender_email` |
| `subject` | VARCHAR(500) | No | |
| `body` | TEXT | No | Exactly what was sent |
| `gmail_thread_id` | VARCHAR(128) | Yes | From the source Gmail message, to reply in-thread |
| `gmail_message_id` | VARCHAR(128) | Yes | ID of the sent message |
| `status` | VARCHAR(16) | No | `PENDING` / `SENT` / `FAILED` |
| `error_message` | TEXT | Yes | |
| `sent_at` | DATETIME(6) | Yes | |
| `created_at`, `updated_at` | DATETIME(6) | No | |

- Unique (`request_id`, `kind`) — each email type is sent at most once per PO.
- Retry behaviour is decided when Step 4 is planned.

### 8.6 Relationships

```
products ─1:N─ product_discount_slabs
products ─1:N─ po_line_checks ─1:1─ po_request_items ─N:1─ po_requests
po_requests ─1:N─ po_line_resolutions
po_requests ─1:N─ outbound_emails
po_requests ─1:1─ purchase_orders   (existing; carries resolutions into the PO)
```

---

## 9. Build steps

Each step is planned in detail, approved, built and reviewed on its own before the next starts.

| Step | Scope | Done when |
|---|---|---|
| **1a** | `products` and `product_discount_slabs` tables, migration, create / read / update / delete API with validation | Products and slabs can be managed through the API |
| **1b** | Products screens (list, form with discount slabs) | Products and slabs can be managed in the app |
| **2** | `po_line_checks`, check logic, run after extraction and on line edits, check existing `PENDING_REVIEW` requests, flags on the review screen | Each request line shows its product, price and shipper status |
| **3** | Resolution actions, `po_line_resolutions`, Accept blocked by open blocking issues, auto-logged warnings on Accept, Resolutions section on the PO screen | Every flag can be resolved and the history appears on the PO |
| **4** | `outbound_emails`, `gmail.send` scope, received / discrepancy / accepted / rejected emails | Customers receive the three emails in the PO thread |

---

## 10. Out of scope (parked)

- Amended PO versions for a repeated PO number
- Customer article number → internal SKU mapping
- Customer-specific pricing or discounts; customer master
- MRP / markdown checks; tax / HSN checks
- Product status (active / phased-out)
- UoM conversion (cases, pallets)
- Stock availability, shipment planning and smart shipping (combining nearby customers' orders)
- Invoice generation
- Multiple email accounts
- Reading customer email replies automatically
- Changes to the Excel export
- Adjusting the demo PDFs so the demo shows both matching and mismatching lines (separate task)

---

## 11. Known limitations

- A customer that writes its own article number instead of our SKU will be flagged `NOT_SUPPLIED`.
- A customer ordering in cases while our unit is single items will be read as single items.
- The current demo PDFs show list prices per line and the discount on the PO total, so any line that
  qualifies for a slab discount will flag `MISMATCH` until the demo PDFs are adjusted.
- Resolution records do not record the reviewer's identity (no login).
