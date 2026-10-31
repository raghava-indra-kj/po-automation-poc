# PO Automation — Database Schema (Version 1)

*Status: version 1, final — the stable base, signed off in Stabilization Milestone S5. Last updated:
2026-10-31.*
*This document lists every table and column of version 1: the 19 tables built by migrations
0001–0010, plus the order-line changes made by Stabilization Milestone S2 (migration 0011) and the
unit check added by Milestone S6 (migration 0012). Later
features add to this schema under the rules in §3. The work that makes this schema true is tracked in
[stabilization-roadmap.md](stabilization-roadmap.md).*

**Legend** — **Existing**: built, unchanged · **Changed (S2)**: column added or made required by
migration 0011 · **Changed (S6)**: column or allowed value added by migration 0012.

---

## 1. Conventions

- **Database:** MySQL 8, InnoDB.
- **Keys:** every table has `id BIGINT UNSIGNED AUTO_INCREMENT` as its primary key (`pk_<table>`).
- **Time:** `DATETIME(6)` in UTC. `created_at` / `updated_at` are set by the database
  (`CURRENT_TIMESTAMP(6)`, `ON UPDATE` for `updated_at`).
- **Money:** amounts `DECIMAL(18,2)`; unit prices `DECIMAL(18,4)`; quantities `DECIMAL(18,3)`;
  tax rates `DECIMAL(7,4)`; discount percentages `DECIMAL(5,2)`.
- **Currency:** INR only (`CHECK (currency = 'INR')`).
- **Status columns:** `VARCHAR` with a `CHECK` constraint listing the allowed values.
- **Constraint names:** check constraints `ck_<table>_<name>`, foreign keys
  `fk_<table>_<column>_<referred table>`; unique keys and indexes are named explicitly (listed with
  each table).
- **Units:** every product has one unit (`products.uom`). In version 1 a PO quantity is read in the
  product's unit. The PO line keeps the customer's `uom` text; when it is filled in and differs from the
  product's unit the line gets the warning *Unit differs* (S6). There is no unit conversion.

## 2. What "stable" means

These hold for every accepted purchase order once the stabilization roadmap is done:

| # | Guarantee | Enforced by |
|---|---|---|
| G1 | Every order line is linked to an existing product | `purchase_order_items.product_id` NOT NULL, foreign key RESTRICT |
| G2 | A product used by an order cannot be deleted | Foreign key RESTRICT + 409 `products.in_use` from the products API |
| G3 | Every order has a customer and a ship-to address | `purchase_orders.customer_id` and `ship_to_address_id` NOT NULL |
| G4 | Every order line has a unit price | `purchase_order_items.unit_price` NOT NULL |
| G5 | Accept decides on the current product master | Line checks re-run inside the Accept transaction |
| G6 | Flags on requests waiting for review follow product master changes | Re-check on product create, edit and delete |
| G7 | Later features only add tables and columns | The migration rules in §3 |

## 3. Rules for every later migration

1. **Add, don't change.** New tables and new columns only; no renames, no type changes, no dropped
   columns on existing tables.
2. **New columns on existing tables** are nullable or have a server default. A NOT NULL column
   without a default comes with a one-off backfill command (the pattern used for line checks and
   customer links).
3. **Documents keep snapshots.** A row that represents a document (an order, later a shipment or an
   invoice) copies the names, addresses and prices it shows, so editing master data never changes
   history.
4. **Links to master data use RESTRICT**, and the service returns a 409 with a clear message before
   the database refuses.
5. **New status values** extend the existing `CHECK` lists; existing values keep their meaning.

## 4. Tables at a glance

| # | Area | Table | Status |
|---|---|---|---|
| 1 | Intake | `gmail_connections` | Existing |
| 2 | Intake | `gmail_sync_runs` | Existing |
| 3 | Intake | `gmail_messages` | Existing |
| 4 | Intake | `source_documents` | Existing |
| 5 | Intake | `contact_submissions` | Existing |
| 6 | Intake | `contact_submission_limits` | Existing |
| 7 | Processing | `processing_jobs` | Existing |
| 8 | Processing | `processing_attempts` | Existing |
| 9 | Master data | `products` | Existing |
| 10 | Master data | `product_discount_slabs` | Existing |
| 11 | Master data | `customers` | Existing |
| 12 | Master data | `customer_addresses` | Existing |
| 13 | Review | `po_requests` | Existing |
| 14 | Review | `po_request_items` | Existing |
| 15 | Review | `po_line_checks` | Changed (S6) |
| 16 | Review | `po_line_resolutions` | Changed (S6) |
| 17 | Review | `outbound_emails` | Existing |
| 18 | Orders | `purchase_orders` | Changed (S2) |
| 19 | Orders | `purchase_order_items` | Changed (S2) |

---

## 5. Intake and processing

### 5.1 `gmail_connections` — Existing
The connected Google account and its encrypted tokens.

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `google_account_id` | VARCHAR(255) `utf8mb4_bin` | No | Unique `uq_gc_account` |
| `email` | VARCHAR(320) | No | |
| `status` | VARCHAR(24) | No | `CONNECTED` / `DISCONNECTED` / `REAUTH_REQUIRED`; default `CONNECTED` |
| `access_token_encrypted` | TEXT | Yes | |
| `refresh_token_encrypted` | TEXT | Yes | |
| `token_expires_at` | DATETIME(6) | Yes | |
| `last_synced_at` | DATETIME(6) | Yes | |
| `created_at`, `updated_at` | DATETIME(6) | No | |

### 5.2 `gmail_sync_runs` — Existing
One mailbox scan.

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `connection_id` | BIGINT UNSIGNED | No | FK → `gmail_connections`, RESTRICT |
| `gmail_query` | VARCHAR(1024) | No | |
| `status` | VARCHAR(24) | No | `RUNNING` / `SUCCEEDED` / `PARTIAL` / `FAILED`; default `RUNNING` |
| `pages_fetched` | INT UNSIGNED | No | Default 0 |
| `messages_discovered` | INT UNSIGNED | No | Default 0 |
| `new_messages` | INT UNSIGNED | No | Default 0 |
| `error_code` | VARCHAR(100) | Yes | |
| `error_message` | TEXT | Yes | |
| `next_page_token` | VARCHAR(2048) `utf8mb4_bin` | Yes | |
| `http_status` | SMALLINT UNSIGNED | Yes | |
| `started_at` | DATETIME(6) | No | Default now |
| `finished_at` | DATETIME(6) | Yes | |

Index `idx_gsr_connection_started` (`connection_id`, `started_at`).

### 5.3 `gmail_messages` — Existing
A Gmail message seen during a sync.

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `connection_id` | BIGINT UNSIGNED | No | FK → `gmail_connections`, RESTRICT |
| `first_seen_sync_run_id` | BIGINT UNSIGNED | No | FK → `gmail_sync_runs`, RESTRICT; index `idx_gm_first_run` |
| `gmail_message_id` | VARCHAR(128) `utf8mb4_bin` | No | Unique `uq_gm_message` with `connection_id` |
| `gmail_thread_id` | VARCHAR(128) `utf8mb4_bin` | Yes | Used to reply in the same thread |
| `received_at` | DATETIME(6) | Yes | |
| `fetched_at` | DATETIME(6) | Yes | |
| `created_at`, `updated_at` | DATETIME(6) | No | |

### 5.4 `source_documents` — Existing
Every incoming file: Gmail attachment, manual upload or contact-page upload.

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `source` | VARCHAR(16) | No | `GMAIL` / `UPLOAD` / `CONTACT_FORM` |
| `gmail_message_record_id` | BIGINT UNSIGNED | Yes | FK → `gmail_messages`, CASCADE |
| `gmail_part_key` | VARCHAR(255) `utf8mb4_bin` | Yes | Unique `uq_sd_gmail_part` with `gmail_message_record_id` |
| `gmail_attachment_id` | VARCHAR(512) `utf8mb4_bin` | Yes | |
| `original_filename` | VARCHAR(255) | Yes | |
| `sender_email` | VARCHAR(320) | Yes | |
| `email_subject` | VARCHAR(500) | Yes | |
| `mime_type` | VARCHAR(150) | Yes | |
| `file_size_bytes` | BIGINT UNSIGNED | Yes | > 0 |
| `storage_key` | VARCHAR(512) | Yes | File location in storage |
| `file_sha256` | CHAR(64) `ascii_bin` | Yes | |
| `classification` | VARCHAR(8) | Yes | `PO` / `NOT_PO`; null until identified |
| `received_at` | DATETIME(6) | No | |
| `created_at`, `updated_at` | DATETIME(6) | No | |

Indexes `idx_sd_classification` (`classification`), `idx_sd_source_received` (`source`,
`received_at`). Check `sd_source_reference`: a Gmail document has a message and part key; an upload
or contact-form document has neither, and no attachment id.

### 5.5 `contact_submissions` — Existing
Contact details sent with a contact-page order.

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `source_document_id` | BIGINT UNSIGNED | No | FK → `source_documents`, CASCADE; unique `uq_cs_document` |
| `idempotency_key` | VARCHAR(36) `ascii_bin` | No | Unique `uq_cs_idempotency` |
| `payload_sha256` | VARCHAR(64) `ascii_bin` | No | |
| `first_name`, `last_name` | VARCHAR(100) | No | |
| `email` | VARCHAR(320) | No | |
| `phone` | VARCHAR(32) | No | |
| `company_name` | VARCHAR(255) | No | |
| `message` | TEXT | Yes | |
| `submitted_at` | DATETIME(6) | No | |

### 5.6 `contact_submission_limits` — Existing
Per-client rate limiting for the contact page.

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `client_key` | VARCHAR(64) `ascii_bin` | No | Unique `uq_csl_window` with `window_start` |
| `window_start` | DATETIME(6) | No | Index `idx_csl_window` |
| `request_count` | INT UNSIGNED | No | |

### 5.7 `processing_jobs` — Existing
Durable background work with retries: fetching mail, downloading, identifying, extracting and
sending customer emails.

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `gmail_message_record_id` | BIGINT UNSIGNED | Yes | FK → `gmail_messages`, CASCADE; `FETCH_MESSAGE` only |
| `source_document_id` | BIGINT UNSIGNED | Yes | FK → `source_documents`, CASCADE; all other stages |
| `stage` | VARCHAR(24) | No | `FETCH_MESSAGE` / `DOWNLOAD` / `IDENTIFY` / `EXTRACT` / `EMAIL_RECEIVED` / `EMAIL_DISCREPANCY` / `EMAIL_DECISION` |
| `status` | VARCHAR(24) | No | `PENDING` / `RUNNING` / `RETRY_WAIT` / `SUCCEEDED` / `FAILED`; default `PENDING` |
| `attempt_count` | INT UNSIGNED | No | Default 0 |
| `max_attempts` | SMALLINT UNSIGNED | No | > 0; default 3 |
| `next_attempt_at` | DATETIME(6) | No | Default now |
| `lease_expires_at` | DATETIME(6) | Yes | |
| `last_error_code` | VARCHAR(100) | Yes | |
| `last_error_message` | TEXT | Yes | |
| `completed_at` | DATETIME(6) | Yes | |
| `created_at`, `updated_at` | DATETIME(6) | No | |

Unique `uq_pj_message_stage` (`gmail_message_record_id`, `stage`), `uq_pj_document_stage`
(`source_document_id`, `stage`); index `idx_pj_due` (`status`, `next_attempt_at`). Check
`pj_stage_subject`: `FETCH_MESSAGE` jobs point at a message only; every other stage points at a
document only.

### 5.8 `processing_attempts` — Existing
One execution of a job.

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `job_id` | BIGINT UNSIGNED | No | FK → `processing_jobs`, CASCADE |
| `attempt_number` | INT UNSIGNED | No | > 0; unique `uq_pa_job_attempt` with `job_id` |
| `status` | VARCHAR(16) | No | `RUNNING` / `SUCCEEDED` / `FAILED`; default `RUNNING` |
| `started_at` | DATETIME(6) | No | Default now |
| `finished_at` | DATETIME(6) | Yes | |
| `error_code` | VARCHAR(100) | Yes | |
| `error_message` | TEXT | Yes | |
| `error_details` | JSON | Yes | |
| `is_retryable` | BOOLEAN | No | Default false |
| `http_status` | SMALLINT UNSIGNED | Yes | |
| `provider` | VARCHAR(64) | Yes | AI provider |
| `model` | VARCHAR(128) | Yes | AI model |
| `provider_request_id` | VARCHAR(255) | Yes | |
| `duration_ms` | INT UNSIGNED | Yes | |

---

## 6. Master data

### 6.1 `products` — Existing

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `sku` | VARCHAR(100) | No | Unique `uq_prod_sku`; matched to PO product codes ignoring case and spaces |
| `name` | VARCHAR(255) | No | |
| `uom` | VARCHAR(40) | No | The product's unit, e.g. Bottle, Bag, Kg |
| `shipper_size` | INT UNSIGNED | No | ≥ 1; units per shipper |
| `list_price` | DECIMAL(18,4) | No | ≥ 0; INR per unit |
| `created_at`, `updated_at` | DATETIME(6) | No | |

A product used by a purchase order line cannot be deleted (G2: foreign key from S2, 409 message from
S4).

### 6.2 `product_discount_slabs` — Existing

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `product_id` | BIGINT UNSIGNED | No | FK → `products`, CASCADE |
| `min_quantity` | DECIMAL(18,3) | No | > 0; inclusive |
| `max_quantity` | DECIMAL(18,3) | Yes | ≥ `min_quantity`; null means "and above" |
| `discount_pct` | DECIMAL(5,2) | No | 0–100 |
| `created_at`, `updated_at` | DATETIME(6) | No | |

Unique `uq_pds_min_quantity` (`product_id`, `min_quantity`). Ranges of one product never overlap
(checked by the service).

### 6.3 `customers` — Existing

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `name` | VARCHAR(255) | No | |
| `gstin` | VARCHAR(20) | Yes | Unique `uq_cust_gstin`; stored trimmed and upper-case |
| `contact_email` | VARCHAR(320) | Yes | Unique `uq_cust_contact_email`; stored lower-case |
| `created_at`, `updated_at` | DATETIME(6) | No | |

A customer linked to a request or purchase order cannot be deleted (409 `customers.in_use`).

### 6.4 `customer_addresses` — Existing

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `customer_id` | BIGINT UNSIGNED | No | FK → `customers`, CASCADE |
| `name` | VARCHAR(255) | Yes | Location name, e.g. "Warehouse Two"; matches the PO's ship-to name field |
| `address` | TEXT | No | The full address as printed on purchase orders; matched against `ship_to_address` |
| `city` | VARCHAR(100) | Yes | Kept, no longer edited (S6): POs carry the address as one text |
| `region` | VARCHAR(100) | Yes | Kept, no longer edited (S6) |
| `postal_code` | VARCHAR(20) | Yes | Kept, no longer edited (S6) |
| `is_default` | BOOLEAN | No | Default false; at most one per customer (service) |
| `created_at`, `updated_at` | DATETIME(6) | No | |

Addresses keep their ids when a customer is edited. An address linked to a request or purchase order
cannot be removed (409 `customers.address_in_use`).

---

## 7. Requests and review

**PO header fields** — the same 22 columns appear on `po_requests` and `purchase_orders`. All are
nullable on `po_requests` except `currency`; on `purchase_orders`, `po_number`, `po_date`,
`buyer_name` and `supplier_name` are also required.

| Column | Type |
|---|---|
| `po_number` | VARCHAR(100) |
| `po_date` | DATE |
| `currency` | CHAR(3) `ascii_bin`; default `INR`; `CHECK (currency = 'INR')` |
| `buyer_name`, `supplier_name`, `bill_to_name`, `ship_to_name` | VARCHAR(255) |
| `buyer_address`, `supplier_address`, `bill_to_address`, `ship_to_address` | TEXT |
| `buyer_gstin`, `supplier_gstin` | VARCHAR(20) |
| `subtotal`, `discount_amount`, `tax_amount`, `grand_total` | DECIMAL(18,2) |
| `tax_rate` | DECIMAL(7,4) |
| `requested_delivery_date` | DATE |
| `delivery_instructions`, `payment_terms`, `notes` | TEXT |

**PO item fields** — the same 10 columns appear on `po_request_items` and `purchase_order_items`.
All are nullable on `po_request_items` except `line_number`; see §8.2 for the order side.

| Column | Type | Note |
|---|---|---|
| `line_number` | INT UNSIGNED | > 0; unique per parent |
| `product_code` | VARCHAR(100) | As written on the customer's PO |
| `description` | TEXT | |
| `hsn_code` | VARCHAR(20) | |
| `quantity` | DECIMAL(18,3) | Read in the product's unit (§1) |
| `uom` | VARCHAR(40) | The customer's unit text; display only |
| `pack_size` | VARCHAR(100) | |
| `unit_price` | DECIMAL(18,4) | |
| `tax_rate` | DECIMAL(7,4) | |
| `line_amount` | DECIMAL(18,2) | Recalculated when a resolution changes quantity or price; PO header totals stay as the customer sent them |

### 7.1 `po_requests` — Existing
An identified PO under review.

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `reference` | VARCHAR(16) `ascii_bin` | No | Unique `uq_pr_reference`, e.g. `REQ-7K9M2X8P4Q6D` |
| `source_document_id` | BIGINT UNSIGNED | No | FK → `source_documents`, RESTRICT; unique `uq_pr_source_document` |
| *PO header fields* | | | See above |
| `status` | VARCHAR(24) | No | `PROCESSING` / `PENDING_REVIEW` / `ACCEPTED` / `REJECTED` / `FAILED`; default `PROCESSING` |
| `sender_email` | VARCHAR(320) | Yes | |
| `email_subject` | VARCHAR(500) | Yes | |
| `extraction_warnings` | JSON | Yes | Missing or invalid extracted fields |
| `rejection_reason` | TEXT | Yes | |
| `reviewed_at` | DATETIME(6) | Yes | |
| `customer_id` | BIGINT UNSIGNED | Yes | FK → `customers`, RESTRICT; set by matching or a reviewer action |
| `ship_to_address_id` | BIGINT UNSIGNED | Yes | FK → `customer_addresses`, RESTRICT |
| `created_at`, `updated_at` | DATETIME(6) | No | |

Indexes `idx_pr_status_created` (`status`, `created_at`), `idx_pr_po_number` (`po_number`).

### 7.2 `po_request_items` — Existing

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `request_id` | BIGINT UNSIGNED | No | FK → `po_requests`, CASCADE |
| *PO item fields* | | | See above |

Unique `uq_pri_line` (`request_id`, `line_number`).

### 7.3 `po_line_checks` — Existing
Result of comparing one request line with the product master. Replaced on every re-check; product
values are copied at check time.

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `request_item_id` | BIGINT UNSIGNED | No | FK → `po_request_items`, CASCADE; unique `uq_plc_item` |
| `product_id` | BIGINT UNSIGNED | Yes | FK → `products`, SET NULL |
| `product_match_status` | VARCHAR(24) | No | `MATCHED` / `NOT_SUPPLIED` / `MISSING_CODE` |
| `list_price` | DECIMAL(18,4) | Yes | |
| `discount_pct` | DECIMAL(5,2) | Yes | Slab chosen for the line quantity |
| `expected_unit_price` | DECIMAL(18,4) | Yes | List price less the slab discount |
| `price_status` | VARCHAR(24) | No | `MATCH` / `MISMATCH` / `MISSING_PO_PRICE` / `NOT_CHECKED` |
| `shipper_size` | INT UNSIGNED | Yes | |
| `suggested_quantity` | DECIMAL(18,3) | Yes | Rounded down to full shippers |
| `quantity_status` | VARCHAR(24) | No | `FULL_SHIPPERS` / `NOT_FULL_SHIPPERS` / `BELOW_ONE_SHIPPER` / `NOT_CHECKED` |
| `unit_status` | VARCHAR(16) | No | **New (S6).** `MATCH` / `MISMATCH` / `NOT_CHECKED`; default `NOT_CHECKED`. PO unit compared with `products.uom` ignoring case and spaces; `MISMATCH` raises the warning `UNIT_MISMATCH` |
| `checked_at` | DATETIME(6) | No | |

Checks are re-run after extraction and after review edits and resolutions. Stabilization adds two
more moments: on Accept (G5, S3) and on product master changes for requests waiting for review
(G6, S4).

### 7.4 `po_line_resolutions` — Existing
Append-only log of reviewer actions, per line or for the whole request.

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `request_id` | BIGINT UNSIGNED | No | FK → `po_requests`, CASCADE |
| `line_number` | INT UNSIGNED | Yes | > 0; copied, not referenced; null for request-level issues |
| `issue` | VARCHAR(32) | No | `PRICE_MISMATCH` / `MISSING_PO_PRICE` / `NOT_SUPPLIED` / `MISSING_CODE` / `NOT_FULL_SHIPPERS` / `BELOW_ONE_SHIPPER` / `UNIT_MISMATCH` (S6) / `NEW_CUSTOMER` / `NEW_ADDRESS` |
| `action` | VARCHAR(32) | No | `USE_OUR_PRICE` / `KEEP_CUSTOMER_PRICE` / `MAP_PRODUCT` / `REMOVE_LINE` / `APPLY_ROUNDED_QTY` / `ROUND_UP_TO_ONE_SHIPPER` / `KEEP_AS_ORDERED` / `LINK_CUSTOMER` / `CREATE_CUSTOMER` / `LINK_ADDRESS` / `ADD_ADDRESS` |
| `field` | VARCHAR(24) | Yes | `unit_price` / `quantity` / `product_code` / `customer` / `ship_to_address` |
| `old_value`, `new_value` | VARCHAR(255) | Yes | |
| `note` | TEXT | Yes | |
| `created_at` | DATETIME(6) | No | |

Index `idx_plr_request_line` (`request_id`, `line_number`).

### 7.5 `outbound_emails` — Existing
Customer emails about a request, sent through processing jobs.

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `request_id` | BIGINT UNSIGNED | No | FK → `po_requests`, CASCADE |
| `kind` | VARCHAR(16) | No | `RECEIVED` / `DISCREPANCY` / `ACCEPTED` / `REJECTED`; unique `uq_oe_request_kind` with `request_id` |
| `recipient` | VARCHAR(320) | No | |
| `subject` | VARCHAR(500) | No | |
| `body` | TEXT | No | |
| `gmail_thread_id` | VARCHAR(128) `utf8mb4_bin` | Yes | |
| `gmail_message_id` | VARCHAR(128) `utf8mb4_bin` | Yes | |
| `status` | VARCHAR(16) | No | `PENDING` / `SENT` / `FAILED`; default `PENDING` |
| `error_message` | TEXT | Yes | |
| `sent_at` | DATETIME(6) | Yes | |
| `created_at`, `updated_at` | DATETIME(6) | No | |

---

## 8. Orders

### 8.1 `purchase_orders` — Changed (S2)
The accepted order: a snapshot of its request, created by Accept and not edited afterwards.

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `source_request_id` | BIGINT UNSIGNED | No | FK → `po_requests`, RESTRICT; unique `uq_po_source_request` |
| *PO header fields* | | | See §7; `po_number`, `po_date`, `buyer_name`, `supplier_name` required |
| `accepted_at` | DATETIME(6) | No | Index `idx_po_accepted_at` |
| `customer_id` | BIGINT UNSIGNED | **No** | FK → `customers`, RESTRICT. **Changed (S2):** now required (G3) |
| `ship_to_address_id` | BIGINT UNSIGNED | **No** | FK → `customer_addresses`, RESTRICT. **Changed (S2):** now required (G3) |
| `created_at`, `updated_at` | DATETIME(6) | No | |

Indexes `idx_po_number` (`po_number`), `idx_po_date` (`po_date`).

### 8.2 `purchase_order_items` — Changed (S2)

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `purchase_order_id` | BIGINT UNSIGNED | No | FK → `purchase_orders`, CASCADE |
| `product_id` | BIGINT UNSIGNED | **No** | **New (S2).** FK → `products`, RESTRICT; index `idx_poi_product`; copied from the line check on Accept (G1, G2) |
| `line_number` | INT UNSIGNED | No | > 0; unique `uq_poi_line` with `purchase_order_id` |
| `product_code` | VARCHAR(100) | Yes | As on the customer's PO |
| `description` | TEXT | No | |
| `hsn_code` | VARCHAR(20) | Yes | |
| `quantity` | DECIMAL(18,3) | No | > 0; in the product's unit |
| `uom` | VARCHAR(40) | Yes | Display only |
| `pack_size` | VARCHAR(100) | Yes | |
| `unit_price` | DECIMAL(18,4) | **No** | **Changed (S2):** now required (G4) |
| `tax_rate` | DECIMAL(7,4) | Yes | |
| `line_amount` | DECIMAL(18,2) | Yes | |

---

## 9. All relationships

| From | Column | To | On delete |
|---|---|---|---|
| `gmail_sync_runs` | `connection_id` | `gmail_connections` | RESTRICT |
| `gmail_messages` | `connection_id` | `gmail_connections` | RESTRICT |
| `gmail_messages` | `first_seen_sync_run_id` | `gmail_sync_runs` | RESTRICT |
| `source_documents` | `gmail_message_record_id` | `gmail_messages` | CASCADE |
| `contact_submissions` | `source_document_id` | `source_documents` | CASCADE |
| `processing_jobs` | `gmail_message_record_id` | `gmail_messages` | CASCADE |
| `processing_jobs` | `source_document_id` | `source_documents` | CASCADE |
| `processing_attempts` | `job_id` | `processing_jobs` | CASCADE |
| `product_discount_slabs` | `product_id` | `products` | CASCADE |
| `customer_addresses` | `customer_id` | `customers` | CASCADE |
| `po_requests` | `source_document_id` | `source_documents` | RESTRICT |
| `po_requests` | `customer_id` | `customers` | RESTRICT |
| `po_requests` | `ship_to_address_id` | `customer_addresses` | RESTRICT |
| `po_request_items` | `request_id` | `po_requests` | CASCADE |
| `po_line_checks` | `request_item_id` | `po_request_items` | CASCADE |
| `po_line_checks` | `product_id` | `products` | SET NULL |
| `po_line_resolutions` | `request_id` | `po_requests` | CASCADE |
| `outbound_emails` | `request_id` | `po_requests` | CASCADE |
| `purchase_orders` | `source_request_id` | `po_requests` | RESTRICT |
| `purchase_orders` | `customer_id` | `customers` | RESTRICT |
| `purchase_orders` | `ship_to_address_id` | `customer_addresses` | RESTRICT |
| `purchase_order_items` | `purchase_order_id` | `purchase_orders` | CASCADE |
| `purchase_order_items` | `product_id` | `products` | RESTRICT *(S2)* |

## 10. After version 1

Stock, shipping and invoicing are designed in
[order-fulfilment-schema.md](order-fulfilment-schema.md) and are not part of version 1. When they are
built, they follow the rules in §3: new tables, and new nullable or defaulted columns on existing
tables.
