# Order Fulfilment — Final Approach & Database Schema

*Status: final draft for review, not implemented. Last updated: 2026-10-31.*
*Scope: stock, vehicle-based shipping (including split orders), invoicing and order statuses —
Milestones 9–12. Replaces the schema sketch in plan §13.6. Diagram source:
[order-fulfilment-schema.d2](order-fulfilment-schema.d2).*

There is no production data, so existing tables are changed where that makes the design cleaner.
Everything not listed here stays as it is.

---

## 1. Approach in one page

- **Every ordered unit is always in exactly one shipment.** The shipment's status says where it is —
  planned, on hold, dispatched or cancelled. Split orders are therefore normal: a PO line can be
  spread over any number of shipments, and for every line planned + on hold + dispatched +
  cancelled = ordered.
- **Shipping is planned by vehicle type, executed with a real vehicle.** The rules choose the
  smallest vehicle type that carries a load by weight **and** volume, within what the delivery site
  accepts, and split loads that no allowed vehicle can carry. At dispatch the user records the actual
  vehicle — from the company's own fleet or a hired one — and it is checked against the load.
- **Dates are part of the plan.** Each shipment has a ready date, a planned dispatch date and an
  expected delivery date, and is marked **late** when it cannot meet the customer's requested date.
- **Stock follows shipments.** Planning reserves stock, cancelling releases it, dispatching removes
  it — each through a recorded stock movement.
- **Invoicing follows dispatch.** Every dispatched shipment gets exactly one invoice, so a line split
  over three shipments is invoiced on three invoices, never more than was dispatched.
- **Statuses come from the numbers.** A PO's fulfilment and billing status are recomputed from its
  shipments and invoices after every action, never set by hand.

## 2. Lifecycles, rules and actions

### 2.1 Shipment lifecycle

```
            accept / re-plan / split          dispatch (with a vehicle)
  (new) ───────────────────────────▶ PLANNED ───────────────────────────▶ DISPATCHED (final)
    │                                 │  ▲
    │ accept (short, no partial)      │  │ re-plan (stock arrived)
    ▼                                 │  │
  ON_HOLD ◀───────────── split ───────┘  │
    │   └────────────────────────────────┘
    │ cancel                         cancel
    └──────────────▶ CANCELLED ◀──────────── PLANNED
```

| Action | Allowed from | Result | Stock |
|---|---|---|---|
| **Accept PO** | — | Shipments created by the rules (§2.2) | Reserve for planned shipments |
| **Re-plan** | ON_HOLD | Available quantity moves into new PLANNED shipment(s), planned by the same rules; the rest stays on hold | Reserve |
| **Split** *(manual)* | PLANNED, ON_HOLD | Chosen quantities move into a new shipment with the same status (§2.4) | None |
| **Reschedule** | PLANNED, ON_HOLD | New planned dispatch date; expected delivery and late flag recomputed | None |
| **Change vehicle type** | PLANNED, ON_HOLD | Reviewer picks another allowed type that can carry the load | None |
| **Dispatch** | PLANNED | DISPATCHED with vehicle details (§2.5); draft invoice created | On hand and reserved reduced |
| **Cancel** | PLANNED, ON_HOLD | CANCELLED; those units will not be delivered | Release if it was planned |

Every action writes a `shipment_events` row and recomputes the PO statuses.

### 2.2 Shipping rules on acceptance

Inputs: available stock (on hand − reserved), each product's weight and volume per unit, the delivery
address (partial delivery allowed, max kg per delivery, largest vehicle accepted, transit days), the
active vehicle types and the PO's requested delivery date.

1. **Ship now / backorder.** For each line, ship now = the lower of ordered and available; the rest
   is backorder.
2. **Hold.** If nothing can ship now, or a backorder exists and partial delivery is not allowed →
   **HOLD**: one ON_HOLD shipment with everything.
3. **Allowed vehicles.** Active vehicle types up to the address's largest accepted type (by size
   order). Each type's limits are its max volume and the lower of its max weight and the address's
   max kg per delivery.
4. **Choose the vehicle.** If the whole ship-now load fits in an allowed type by weight and volume,
   use the **smallest** such type — one shipment.
5. **Split when nothing fits.** Otherwise fill the **largest** allowed type in line order, splitting a
   line in whole units when needed; repeat with the rest, choosing the smallest type that fits each
   remaining load.
6. **Backorder shipment.** With partial delivery allowed, the backorder becomes one more ON_HOLD
   shipment; its vehicle type is chosen the same way when it is re-planned.
7. **Dates.** Ready date = today for stock on hand, or the next receipt date for on-hold shipments.
   Planned dispatch date = the requested delivery date − transit days, but not before the ready date
   (or the ready date when there is no requested date). Expected delivery = planned dispatch +
   transit days. If expected delivery is after the requested date, the shipment is **late**.
8. **Decision.** One shipment and no backorder → **ONE_SHIPMENT**; otherwise
   **MULTIPLE_SHIPMENTS**; rule 2 → **HOLD**.
9. **Explain.** Each shipment records its **limiting factor** and **utilisation**, and the PO records
   the reason, e.g. *"Ships in 2 parts: 20 m³ exceeds the 18 m³ of a 14 ft truck, the largest
   vehicle this site accepts"*.

**Missing data.** A product without weight or volume skips that check, and the reason says
"Setup incomplete". With no active vehicle types, loads are not checked and the shipment has no
planned vehicle type.

Before accepting, the reviewer may override with *ship available now* or *hold until complete*.

### 2.3 Limiting factor and utilisation

| `limiting_factor` | Meaning |
|---|---|
| `NONE` | The load fits the chosen vehicle with room to spare |
| `WEIGHT` | Weight decided the vehicle or the split |
| `VOLUME` | Volume decided the vehicle or the split |
| `SITE` | The delivery address's vehicle or weight limit decided it |
| `STOCK` | Short stock created the split or hold |
| `MANUAL` | A reviewer split, re-typed or overrode the shipment |

**Utilisation** = the higher of weight ÷ max weight and volume ÷ max volume of the planned vehicle
type, as a percentage.

### 2.4 Manual split

- **On:** a PLANNED or ON_HOLD shipment of an order that is not closed.
- **Input:** for each line, the quantity to move (0 to leave it); optional planned dispatch date,
  vehicle type and note for the new shipment.
- **Rules:** each moved quantity is > 0 and ≤ that line's quantity in the shipment; at least one unit
  stays and at least one moves.
- **Result:** a new shipment with the same status and kind and the moved quantities. For both
  shipments, weight, volume, utilisation, dates and the late flag are recomputed; each keeps a
  vehicle type that can carry its new load (the smallest allowed type when none was given).
- **Stock:** unchanged — reserved units only move between shipments of the same order.
- **Over capacity:** a split that leaves either shipment with a load that no allowed vehicle type
  can carry is refused.
- **Record:** a `SPLIT` event on both shipments, each pointing to the other; the PO decision becomes
  MULTIPLE_SHIPMENTS, decided by the reviewer.

### 2.5 Dispatch with a vehicle

- The user picks a vehicle from the **register**, or enters a **hired vehicle's registration number**
  (with transporter name) and can choose to save it to the register.
- The vehicle's type must carry the shipment's weight and volume; a larger type than planned is
  fine, a smaller one is refused with the reason.
- Driver name and phone are optional.
- The registration number, transporter and driver are **copied onto the shipment**, so the dispatch
  note and invoice keep them even if the register changes later.

### 2.6 Invoice lifecycle

| Action | Allowed from | Result |
|---|---|---|
| **Dispatch shipment** | — | DRAFT invoice from the shipped quantities at accepted prices |
| **Regenerate draft** | DRAFT | Rebuilt from the current company profile and shipment |
| **Issue** | DRAFT | ISSUED, with the next number of the financial year and today's date; final |

### 2.7 Worked example — vehicles and a split line

Vehicle types (smallest first): **Pickup** 750 kg / 4 m³ · **14 ft truck** 3,500 kg / 18 m³ ·
**32 ft truck** 9,000 kg / 45 m³. The customer's site accepts at most a **14 ft truck**; transit 2
days; requested delivery 5 Nov; today 31 Oct.

Line: 120 units of a product weighing 10 kg and 0.2 m³ per unit. Stock: 100.

| Step | Shipments | Why | Line: planned / hold / dispatched / invoiced |
|---|---|---|---|
| Accept | **S1** 14 ft, 90 units (900 kg, 18 m³, 100% volume) · **S2** Pickup, 10 units (100 kg, 2 m³) · **S3** on hold, 20 units | 100 units = 20 m³ > 18 m³ of the largest allowed truck (`SITE`/`VOLUME`); the remaining 2 m³ fits a pickup; 20 short (`STOCK`) | 100 / 20 / 0 / 0 |
| Dates | S1, S2 dispatch 3 Nov, deliver 5 Nov — on time | Requested 5 Nov − 2 days transit | — |
| Dispatch S1 with own truck MH-12-AB-1234 | S1 dispatched; draft INV | 14 ft truck carries 18 m³ | 10 / 20 / 90 / 0 |
| Dispatch S2 with hired pickup MH-14-XY-9876 | S2 dispatched; draft INV | Hired number entered at dispatch | 0 / 20 / 100 / 0 |
| Issue both invoices | INV/2026-27/0001, 0002 | — | 0 / 20 / 100 / 100 |
| Receive 20 on 7 Nov, re-plan S3 | S3 planned on a **Pickup** (200 kg, 4 m³, 100% volume), dispatch 7 Nov, delivers 9 Nov — **late** | 200 kg and 4 m³ fit the smallest type; stock arrived after the date needed for 5 Nov | 20 / 0 / 100 / 100 |
| Dispatch S3, issue INV/2026-27/0003 | — | — | 0 / 0 / 120 / 120 → **closed** |

A reviewer could still move S3 to a 14 ft truck with **Change vehicle type**.

## 3. Decisions (final unless changed in review)

| # | Decision |
|---|---|
| F1 | Every accepted unit is in exactly one shipment; shipments are the only allocation of order quantity. |
| F2 | Line quantities are derived from shipments and issued invoices; no separate counters. |
| F3 | PO fulfilment and billing statuses are derived, recomputed after every action and stored for lists; "closed" is derived. |
| F4 | Stock changes only together with an append-only stock movement. |
| F5 | Shipments and invoices store snapshots of what they print (addresses, vehicle number, prices, tax rates, seller and buyer details). |
| F6 | Shipping is planned by **vehicle type** (smallest that fits by weight and volume, within the site's limits) and executed with a **vehicle** recorded at dispatch. |
| F7 | One vehicle register for **own and hired** vehicles; hired vehicle numbers can also be entered at dispatch without registering them. |
| F8 | Shipments carry ready, planned dispatch and expected delivery dates; late shipments are allowed and flagged. |
| F9 | Transit days are set per delivery address (default 1). |
| F10 | Volume and weight are stored per unit on the product; the product screen can calculate them from case dimensions and units per case. |
| F11 | Reviewers can split, reschedule and change the vehicle type of PLANNED and ON_HOLD shipments. |
| F12 | Cancelling a shipment means its units will not be delivered; re-planning is the way to ship later. |
| F13 | Seller details live in a one-row **company profile**; nothing else is stored there. |
| F14 | Invoice numbers come from an **invoice number series** per financial year (`INV/2026-27/0001`), taken under a row lock so they are unique and gapless; shipment numbers come from the shipment id (`SHP-000123`). |
| F15 | A draft invoice is created on dispatch and issued by a click; drafts can be regenerated; issued invoices are final. |
| F16 | No delivered status, dispatch or invoice emails, truck availability per day, or multi-customer trips in this scope. |
| F17 | Products, vehicle types and vehicles in use cannot be deleted; vehicle types and vehicles are deactivated instead. |
| F18 | Demo reset deletes orders with their shipments and invoices and clears reservations; stock on hand and history, products, customers, vehicles, the company profile and the invoice number series are kept. |
| F19 | One warehouse. |

## 4. Relationship diagram (D2)

Same content as [order-fulfilment-schema.d2](order-fulfilment-schema.d2); render with
`d2 docs/order-fulfilment-schema.d2 docs/order-fulfilment-schema.svg`. Only keys and the columns that
drive the lifecycle are shown — §5 and §6 list every column.

```d2
direction: right

settings: Company {
  company_profile: {
    shape: sql_table
    id: "bigint" {constraint: primary_key}
    legal_name: "varchar(255)"
    gstin: "varchar(20)"
    state_code: "char(2)"
  }
  invoice_number_series: {
    shape: sql_table
    id: "bigint" {constraint: primary_key}
    financial_year: "varchar(7)" {constraint: unique}
    next_value: "int"
  }
}

fleet: Fleet {
  vehicle_types: {
    shape: sql_table
    id: "bigint" {constraint: primary_key}
    name: "varchar(100)" {constraint: unique}
    max_weight_kg: "decimal(18,3)"
    max_volume_m3: "decimal(18,3)"
    size_order: "int"
    active: "boolean"
  }
  vehicles: {
    shape: sql_table
    id: "bigint" {constraint: primary_key}
    registration_number: "varchar(20)" {constraint: unique}
    vehicle_type_id: "bigint" {constraint: foreign_key}
    ownership: "varchar(8)"
    transporter_name: "varchar(255)"
    active: "boolean"
  }
}

customer_master: Customer master {
  customers: {
    shape: sql_table
    id: "bigint" {constraint: primary_key}
    name: "varchar(255)"
    gstin: "varchar(20)" {constraint: unique}
  }
  customer_addresses: {
    shape: sql_table
    id: "bigint" {constraint: primary_key}
    customer_id: "bigint" {constraint: foreign_key}
    max_vehicle_type_id: "bigint" {constraint: foreign_key}
    state_code: "char(2)"
    partial_delivery_allowed: "boolean"
    max_kg_per_delivery: "decimal(18,3)"
    transit_days: "int"
  }
}

inventory: Inventory {
  products: {
    shape: sql_table
    id: "bigint" {constraint: primary_key}
    sku: "varchar(100)" {constraint: unique}
    net_weight_kg: "decimal(18,3)"
    volume_m3: "decimal(18,6)"
    reorder_level: "decimal(18,3)"
  }
  stock_levels: {
    shape: sql_table
    id: "bigint" {constraint: primary_key}
    product_id: "bigint" {constraint: [foreign_key; unique]}
    on_hand: "decimal(18,3)"
    reserved: "decimal(18,3)"
    next_receipt_date: "date"
  }
  stock_movements: {
    shape: sql_table
    id: "bigint" {constraint: primary_key}
    product_id: "bigint" {constraint: foreign_key}
    shipment_id: "bigint" {constraint: foreign_key}
    movement_type: "varchar(16)"
    on_hand_change: "decimal(18,3)"
    reserved_change: "decimal(18,3)"
  }
}

orders: Orders {
  po_requests: {
    shape: sql_table
    id: "bigint" {constraint: primary_key}
    customer_id: "bigint" {constraint: foreign_key}
    ship_to_address_id: "bigint" {constraint: foreign_key}
  }
  purchase_orders: {
    shape: sql_table
    id: "bigint" {constraint: primary_key}
    source_request_id: "bigint" {constraint: [foreign_key; unique]}
    customer_id: "bigint" {constraint: foreign_key}
    ship_to_address_id: "bigint" {constraint: foreign_key}
    requested_delivery_date: "date"
    fulfilment_status: "varchar(24)"
    billing_status: "varchar(24)"
    shipping_decision: "varchar(20)"
  }
  purchase_order_items: {
    shape: sql_table
    id: "bigint" {constraint: primary_key}
    purchase_order_id: "bigint" {constraint: foreign_key}
    product_id: "bigint" {constraint: foreign_key}
    quantity: "decimal(18,3)"
    unit_price: "decimal(18,4)"
  }
}

shipping: Shipping {
  shipments: {
    shape: sql_table
    id: "bigint" {constraint: primary_key}
    number: "varchar(20)" {constraint: unique}
    purchase_order_id: "bigint" {constraint: foreign_key}
    planned_vehicle_type_id: "bigint" {constraint: foreign_key}
    vehicle_id: "bigint" {constraint: foreign_key}
    status: "varchar(16)"
    planned_dispatch_date: "date"
    expected_delivery_date: "date"
    limiting_factor: "varchar(8)"
    vehicle_number: "varchar(20)"
  }
  shipment_items: {
    shape: sql_table
    id: "bigint" {constraint: primary_key}
    shipment_id: "bigint" {constraint: foreign_key}
    purchase_order_item_id: "bigint" {constraint: foreign_key}
    product_id: "bigint" {constraint: foreign_key}
    quantity: "decimal(18,3)"
    weight_kg: "decimal(18,3)"
    volume_m3: "decimal(18,6)"
  }
  shipment_events: {
    shape: sql_table
    id: "bigint" {constraint: primary_key}
    shipment_id: "bigint" {constraint: foreign_key}
    related_shipment_id: "bigint" {constraint: foreign_key}
    event: "varchar(16)"
  }
}

invoicing: Invoicing {
  invoices: {
    shape: sql_table
    id: "bigint" {constraint: primary_key}
    shipment_id: "bigint" {constraint: [foreign_key; unique]}
    purchase_order_id: "bigint" {constraint: foreign_key}
    customer_id: "bigint" {constraint: foreign_key}
    number: "varchar(30)" {constraint: unique}
    status: "varchar(8)"
    total_amount: "decimal(18,2)"
  }
  invoice_lines: {
    shape: sql_table
    id: "bigint" {constraint: primary_key}
    invoice_id: "bigint" {constraint: foreign_key}
    shipment_item_id: "bigint" {constraint: [foreign_key; unique]}
    quantity: "decimal(18,3)"
    line_total: "decimal(18,2)"
  }
}

fleet.vehicles.vehicle_type_id -> fleet.vehicle_types.id: "N:1"

customer_master.customer_addresses.customer_id -> customer_master.customers.id: "N:1"
customer_master.customer_addresses.max_vehicle_type_id -> fleet.vehicle_types.id: "N:1 (largest vehicle the site accepts)"

inventory.stock_levels.product_id -> inventory.products.id: "1:1"
inventory.stock_movements.product_id -> inventory.products.id: "N:1"
inventory.stock_movements.shipment_id -> shipping.shipments.id: "N:1 (reserve, release, dispatch)"

orders.po_requests.customer_id -> customer_master.customers.id: "N:1"
orders.po_requests.ship_to_address_id -> customer_master.customer_addresses.id: "N:1"
orders.purchase_orders.source_request_id -> orders.po_requests.id: "1:1"
orders.purchase_orders.customer_id -> customer_master.customers.id: "N:1"
orders.purchase_orders.ship_to_address_id -> customer_master.customer_addresses.id: "N:1"
orders.purchase_order_items.purchase_order_id -> orders.purchase_orders.id: "N:1"
orders.purchase_order_items.product_id -> inventory.products.id: "N:1"

shipping.shipments.purchase_order_id -> orders.purchase_orders.id: "N:1"
shipping.shipments.planned_vehicle_type_id -> fleet.vehicle_types.id: "N:1 (planned size)"
shipping.shipments.vehicle_id -> fleet.vehicles.id: "N:1 (vehicle at dispatch)"
shipping.shipment_items.shipment_id -> shipping.shipments.id: "N:1"
shipping.shipment_items.purchase_order_item_id -> orders.purchase_order_items.id: "N:1 (split lines)"
shipping.shipment_items.product_id -> inventory.products.id: "N:1"
shipping.shipment_events.shipment_id -> shipping.shipments.id: "N:1"
shipping.shipment_events.related_shipment_id -> shipping.shipments.id: "N:1 (split from / into)"

invoicing.invoices.shipment_id -> shipping.shipments.id: "1:1"
invoicing.invoices.purchase_order_id -> orders.purchase_orders.id: "N:1"
invoicing.invoices.customer_id -> customer_master.customers.id: "N:1"
invoicing.invoice_lines.invoice_id -> invoicing.invoices.id: "N:1"
invoicing.invoice_lines.shipment_item_id -> shipping.shipment_items.id: "1:1"
```

**Reading the key relations**

| Relation | Meaning |
|---|---|
| `vehicle_types` 1 — N `vehicles` | The register: each real vehicle (own or hired) has one type |
| `vehicle_types` 1 — N `shipments` (planned) | The rules plan each shipment for a vehicle size |
| `vehicles` 1 — N `shipments` (dispatched) | The vehicle that actually carried the shipment |
| `vehicle_types` 1 — N `customer_addresses` | The largest vehicle each delivery site accepts |
| `purchase_order_items` 1 — N `shipment_items` | One order line can be split across many shipments |
| `shipments` 1 — 1 `invoices`; `shipment_items` 1 — 1 `invoice_lines` | Each shipped part is invoiced exactly once |
| `shipments` 1 — N `stock_movements` | Every reservation, release and dispatch is traceable to its shipment |

## 5. Changes to existing tables

| Table | Change | Why |
|---|---|---|
| `products` | add `net_weight_kg` DECIMAL(18,3) null; `volume_m3` DECIMAL(18,6) null (per unit); `reorder_level` DECIMAL(18,3) null | Vehicle choice; low-stock status |
| `customer_addresses` | add `state_code` CHAR(2) null; `partial_delivery_allowed` BOOLEAN not null default true; `max_kg_per_delivery` DECIMAL(18,3) null; `max_vehicle_type_id` FK → `vehicle_types`, RESTRICT, null (no limit); `transit_days` SMALLINT UNSIGNED not null default 1 | GST place of supply; delivery rules; dates |
| `purchase_orders` | add `fulfilment_status`, `billing_status`, `shipping_decision`, `shipping_reason`, `shipping_decided_by`, `shipping_decided_at` (§6.5) | Order lifecycle |
| `purchase_order_items` | add `product_id` BIGINT UNSIGNED not null, FK → `products`, RESTRICT | Stock and shipping work from the product, not its code |

`purchase_order_items.product_id` is copied from the request line's check result on acceptance;
acceptance already requires every line to be matched to a product. The requested delivery date is
already a PO header field.

## 6. New tables

### 6.1 `company_profile` (exactly one row)

Our own company as the seller on invoices — the counterpart of a customer.

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK; always 1 |
| `legal_name` | VARCHAR(255) | No | "Sold by" on invoices |
| `gstin` | VARCHAR(20) | No | |
| `address` | TEXT | No | |
| `state_code` | CHAR(2) | No | Same state as delivery → CGST + SGST; otherwise IGST |
| `updated_at` | DATETIME(6) | No | |

### 6.2 `invoice_number_series`

Gapless invoice numbers per financial year, as GST requires.

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `financial_year` | VARCHAR(7) | No | Unique, e.g. `2026-27` (April–March) |
| `next_value` | INT UNSIGNED | No | `CHECK (next_value >= 1)` |

Issuing an invoice locks the year's row, takes `next_value`, increments it and saves the invoice in
one transaction; a failure rolls everything back, so no number is skipped. The row for a new
financial year is created on its first invoice.

### 6.3 Fleet

**`vehicle_types`** — vehicle sizes used for planning

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `name` | VARCHAR(100) | No | Unique, e.g. "14 ft truck" |
| `max_weight_kg` | DECIMAL(18,3) | No | `CHECK (max_weight_kg > 0)` |
| `max_volume_m3` | DECIMAL(18,3) | No | `CHECK (max_volume_m3 > 0)` |
| `size_order` | SMALLINT UNSIGNED | No | Unique; smaller vehicles have lower numbers |
| `active` | BOOLEAN | No | Default true; only active types are planned |
| `created_at`, `updated_at` | DATETIME(6) | No | |

**`vehicles`** — the register of real vehicles, own and hired

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `registration_number` | VARCHAR(20) | No | Unique; stored upper-case without spaces, e.g. `MH12AB1234` |
| `vehicle_type_id` | BIGINT UNSIGNED | No | FK → `vehicle_types.id`, RESTRICT |
| `ownership` | VARCHAR(8) | No | `OWN` / `HIRED` |
| `transporter_name` | VARCHAR(255) | Yes | For hired vehicles |
| `active` | BOOLEAN | No | Default true |
| `created_at`, `updated_at` | DATETIME(6) | No | |

### 6.4 Inventory

**`stock_levels`**

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `product_id` | BIGINT UNSIGNED | No | FK → `products.id`, unique, RESTRICT |
| `on_hand` | DECIMAL(18,3) | No | `CHECK (on_hand >= 0)` |
| `reserved` | DECIMAL(18,3) | No | `CHECK (reserved >= 0 AND reserved <= on_hand)` |
| `next_receipt_date` | DATE | Yes | |
| `next_receipt_quantity` | DECIMAL(18,3) | Yes | |
| `updated_at` | DATETIME(6) | No | |

Available = `on_hand − reserved`. A product without a row has no stock.

**`stock_movements`** (append-only)

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `product_id` | BIGINT UNSIGNED | No | FK → `products.id`, RESTRICT |
| `movement_type` | VARCHAR(16) | No | `RECEIPT` / `ADJUSTMENT` / `RESERVE` / `RELEASE` / `DISPATCH` |
| `on_hand_change` | DECIMAL(18,3) | No | Signed |
| `reserved_change` | DECIMAL(18,3) | No | Signed |
| `on_hand_after` | DECIMAL(18,3) | No | |
| `reserved_after` | DECIMAL(18,3) | No | |
| `shipment_id` | BIGINT UNSIGNED | Yes | FK → `shipments.id`, ON DELETE SET NULL |
| `note` | TEXT | Yes | Required for adjustments |
| `created_at` | DATETIME(6) | No | |

Index (`product_id`, `created_at`).

| Movement | `on_hand_change` | `reserved_change` | When |
|---|---|---|---|
| RECEIPT | + qty | 0 | Stock received |
| ADJUSTMENT | ± qty | 0 | Stock count correction |
| RESERVE | 0 | + qty | Shipment planned (accept, re-plan) |
| RELEASE | 0 | − qty | Planned shipment cancelled; demo reset |
| DISPATCH | − qty | − qty | Shipment dispatched |

### 6.5 Order status columns on `purchase_orders`

| Column | Type | Null | Values |
|---|---|---|---|
| `fulfilment_status` | VARCHAR(24) | No | `OPEN` / `ON_HOLD` / `PARTIALLY_DISPATCHED` / `DISPATCHED` / `CANCELLED` |
| `billing_status` | VARCHAR(24) | No | `NOT_INVOICED` / `PARTIALLY_INVOICED` / `INVOICED` |
| `shipping_decision` | VARCHAR(20) | No | `ONE_SHIPMENT` / `MULTIPLE_SHIPMENTS` / `HOLD` |
| `shipping_reason` | TEXT | No | Shown to users |
| `shipping_decided_by` | VARCHAR(8) | No | `SYSTEM` / `REVIEWER` |
| `shipping_decided_at` | DATETIME(6) | No | |

Indexes on `fulfilment_status` and `billing_status`.

### 6.6 Shipping

**`shipments`**

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `number` | VARCHAR(20) | No | Unique; `SHP-` + id padded to 6 digits; also the dispatch note number |
| `purchase_order_id` | BIGINT UNSIGNED | No | FK → `purchase_orders.id`, ON DELETE CASCADE |
| `sequence` | INT UNSIGNED | No | 1, 2, … per PO; unique (`purchase_order_id`, `sequence`) |
| `kind` | VARCHAR(16) | No | `NOW` / `BACKORDER` |
| `status` | VARCHAR(16) | No | `PLANNED` / `ON_HOLD` / `DISPATCHED` / `CANCELLED` |
| `ship_to_name` | VARCHAR(255) | Yes | Snapshot of the linked address |
| `ship_to_address` | TEXT | No | Snapshot |
| **Plan** | | | |
| `planned_vehicle_type_id` | BIGINT UNSIGNED | Yes | FK → `vehicle_types.id`, RESTRICT; null when no type is configured |
| `total_weight_kg` | DECIMAL(18,3) | Yes | Null when a product has no weight |
| `total_volume_m3` | DECIMAL(18,6) | Yes | Null when a product has no volume |
| `utilisation_pct` | DECIMAL(5,2) | Yes | §2.3 |
| `limiting_factor` | VARCHAR(8) | No | `NONE` / `WEIGHT` / `VOLUME` / `SITE` / `STOCK` / `MANUAL` |
| `ready_date` | DATE | Yes | Null while waiting for stock with no receipt date |
| `planned_dispatch_date` | DATE | Yes | |
| `expected_delivery_date` | DATE | Yes | |
| `late` | BOOLEAN | No | Expected delivery after the PO's requested date |
| **Dispatch** | | | |
| `vehicle_id` | BIGINT UNSIGNED | Yes | FK → `vehicles.id`, ON DELETE SET NULL; null for an unregistered hired vehicle |
| `vehicle_number` | VARCHAR(20) | Yes | Snapshot; required when dispatched |
| `transporter_name` | VARCHAR(255) | Yes | Snapshot |
| `driver_name` | VARCHAR(100) | Yes | |
| `driver_phone` | VARCHAR(20) | Yes | |
| `dispatched_at` | DATETIME(6) | Yes | |
| `cancelled_at` | DATETIME(6) | Yes | |
| `created_at`, `updated_at` | DATETIME(6) | No | |

Checks: `(status = 'DISPATCHED') = (dispatched_at IS NOT NULL AND vehicle_number IS NOT NULL)`;
`(status = 'CANCELLED') = (cancelled_at IS NOT NULL)`. Index (`status`, `planned_dispatch_date`) for
the dispatch worklist.

**`shipment_items`**

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `shipment_id` | BIGINT UNSIGNED | No | FK → `shipments.id`, ON DELETE CASCADE |
| `purchase_order_item_id` | BIGINT UNSIGNED | No | FK → `purchase_order_items.id`, ON DELETE CASCADE |
| `product_id` | BIGINT UNSIGNED | No | FK → `products.id`, RESTRICT |
| `quantity` | DECIMAL(18,3) | No | `CHECK (quantity > 0)` |
| `weight_kg` | DECIMAL(18,3) | Yes | Quantity × weight per unit at planning time |
| `volume_m3` | DECIMAL(18,6) | Yes | Quantity × volume per unit at planning time |

Unique (`shipment_id`, `purchase_order_item_id`) — a line appears once per shipment, but in as many
shipments as needed. Index (`purchase_order_item_id`).

**`shipment_events`** (append-only)

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `shipment_id` | BIGINT UNSIGNED | No | FK → `shipments.id`, ON DELETE CASCADE |
| `event` | VARCHAR(16) | No | `PLANNED` / `HELD` / `REPLANNED` / `SPLIT` / `RESCHEDULED` / `VEHICLE_CHANGED` / `OVERRIDDEN` / `DISPATCHED` / `CANCELLED` |
| `related_shipment_id` | BIGINT UNSIGNED | Yes | FK → `shipments.id`, ON DELETE CASCADE; the other shipment of a split or re-plan |
| `note` | TEXT | Yes | Reason or reviewer note |
| `created_at` | DATETIME(6) | No | |

### 6.7 Invoicing

**`invoices`** (one per dispatched shipment)

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `shipment_id` | BIGINT UNSIGNED | No | FK → `shipments.id`, unique, ON DELETE CASCADE |
| `purchase_order_id` | BIGINT UNSIGNED | No | FK → `purchase_orders.id`, ON DELETE CASCADE |
| `customer_id` | BIGINT UNSIGNED | No | FK → `customers.id`, RESTRICT |
| `status` | VARCHAR(8) | No | `DRAFT` / `ISSUED` |
| `number` | VARCHAR(30) | Yes | Unique; set when issued, e.g. `INV/2026-27/0001` |
| `invoice_date` | DATE | Yes | Set when issued |
| `seller_name`, `seller_gstin`, `seller_address`, `seller_state_code` | | No | Snapshot of `company_profile` |
| `buyer_name` | VARCHAR(255) | No | Snapshot |
| `buyer_gstin` | VARCHAR(20) | Yes | Snapshot |
| `billing_address` | TEXT | Yes | Snapshot of the PO bill-to |
| `shipping_address` | TEXT | No | Snapshot of the shipment |
| `vehicle_number` | VARCHAR(20) | No | Snapshot of the shipment |
| `place_of_supply` | CHAR(2) | Yes | Delivery address state code |
| `tax_type` | VARCHAR(8) | No | `INTRA` (CGST + SGST) / `INTER` (IGST) |
| `taxable_amount` | DECIMAL(18,2) | No | |
| `cgst_amount`, `sgst_amount`, `igst_amount` | DECIMAL(18,2) | No | 0 where not applicable |
| `round_off` | DECIMAL(6,2) | No | To the nearest rupee |
| `total_amount` | DECIMAL(18,2) | No | |
| `issued_at` | DATETIME(6) | Yes | |
| `created_at`, `updated_at` | DATETIME(6) | No | |

`CHECK ((status = 'ISSUED') = (number IS NOT NULL AND invoice_date IS NOT NULL AND issued_at IS NOT NULL))`.
Indexes (`status`) and (`customer_id`).

**`invoice_lines`**

| Column | Type | Null | Rule |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `invoice_id` | BIGINT UNSIGNED | No | FK → `invoices.id`, ON DELETE CASCADE |
| `line_number` | INT UNSIGNED | No | Unique per invoice |
| `shipment_item_id` | BIGINT UNSIGNED | No | FK → `shipment_items.id`, unique, ON DELETE CASCADE |
| `description` | TEXT | No | Snapshot |
| `hsn_code` | VARCHAR(20) | Yes | Snapshot |
| `quantity` | DECIMAL(18,3) | No | = shipment item quantity |
| `uom` | VARCHAR(40) | Yes | Snapshot |
| `unit_price` | DECIMAL(18,4) | No | Accepted PO price |
| `taxable_amount` | DECIMAL(18,2) | No | |
| `tax_rate` | DECIMAL(7,4) | No | From the PO line (0 when missing, flagged on the draft) |
| `cgst_amount`, `sgst_amount`, `igst_amount` | DECIMAL(18,2) | No | |
| `line_total` | DECIMAL(18,2) | No | |

## 7. Derived quantities and statuses

For each PO line, summed over its `shipment_items` by shipment status:

| Quantity | Formula |
|---|---|
| Planned | items in PLANNED shipments |
| On hold | items in ON_HOLD shipments |
| Dispatched | items in DISPATCHED shipments |
| Cancelled | items in CANCELLED shipments |
| Invoiced | `invoice_lines` of ISSUED invoices |
| Open | planned + on hold |

**Invariants** — checked by the service after every action and covered by tests:

- planned + on hold + dispatched + cancelled = ordered, for every line.
- invoiced ≤ dispatched, for every line.
- `stock_levels.reserved` = that product's quantity in PLANNED shipments.
- Every PLANNED shipment with a planned vehicle type fits it by weight and volume (where known).

**`fulfilment_status`:**

| Condition | Status |
|---|---|
| Open = 0 and dispatched = 0 | `CANCELLED` |
| Open = 0 and dispatched > 0 | `DISPATCHED` |
| Open > 0 and dispatched > 0 | `PARTIALLY_DISPATCHED` |
| Open > 0, dispatched = 0, planned = 0 | `ON_HOLD` |
| Otherwise | `OPEN` |

**`billing_status`:** invoiced = 0 → `NOT_INVOICED`; invoiced = dispatched and fulfilment is
`DISPATCHED` → `INVOICED`; otherwise `PARTIALLY_INVOICED`.

**Closed** (derived): fulfilment is `DISPATCHED` or `CANCELLED` and nothing dispatched is uninvoiced.

## 8. What each action writes

| Action | Tables written |
|---|---|
| **Accept PO** | `purchase_order_items.product_id`; `shipments` (plan and dates), `shipment_items`, `shipment_events`; RESERVE `stock_movements` + `stock_levels` for planned shipments; PO shipping columns and statuses |
| **Receive / adjust stock** | RECEIPT or ADJUSTMENT movement; `stock_levels` (adjustment refused if on hand would fall below reserved) |
| **Re-plan** | On-hold shipment reduced or removed; new PLANNED shipment(s) and items with plan and dates; RESERVE movements; REPLANNED events; PO statuses |
| **Split** | Original items reduced; new shipment and items; plan and dates recomputed on both; SPLIT events; PO shipping decision |
| **Reschedule** | Planned dispatch, expected delivery and late flag; RESCHEDULED event |
| **Change vehicle type** | Planned vehicle type, utilisation, limiting factor `MANUAL`; VEHICLE_CHANGED event |
| **Dispatch** | Shipment DISPATCHED with vehicle snapshot; optional new `vehicles` row for a hired vehicle; DISPATCH movements; DISPATCHED event; DRAFT `invoices` + `invoice_lines`; PO statuses |
| **Cancel** | Shipment CANCELLED; RELEASE movements if it was planned; CANCELLED event; PO statuses |
| **Issue invoice** | Number and date from `invoice_number_series`; ISSUED; PO billing status |

## 9. Integrity rules and where they live

| Rule | Enforced by |
|---|---|
| Non-negative stock; reserved ≤ on hand | DB `CHECK` |
| Positive vehicle limits; unique type names, size order and registration numbers | DB `CHECK` / unique |
| Positive shipment quantities; a line once per shipment | DB `CHECK` / unique |
| Dispatched shipments have a time and vehicle number; cancelled ones a time | DB `CHECK` |
| One invoice per shipment; one invoice line per shipment item; unique invoice numbers | DB unique |
| Issued invoice has number, date and issue time | DB `CHECK` |
| Allowed transitions (§2.1); split rules (§2.4); vehicle at dispatch can carry the load (§2.5) | Service, with row locks on the shipment and stock rows |
| Every unit in exactly one shipment; invoiced ≤ dispatched; reserved = planned | Service after each action, plus tests |
| Products, vehicle types and vehicles in use cannot be deleted | DB RESTRICT, with a clear service message; deactivate instead |

## 10. Demo reset

Delete invoices, shipments (with items and events) and purchase orders; write RELEASE movements so
`stock_levels.reserved` returns to 0; keep stock on hand and its history, products, customers,
vehicle types, vehicles, the company profile and the invoice number series.

## 11. Not in this scope

Multiple warehouses and transfers · truck availability per day and multi-customer trips · routes,
freight charges and transporter master · delivered status and proof of delivery · returns, credit
notes and payments · dispatch and invoice emails · e-way bills · undoing a dispatch.
