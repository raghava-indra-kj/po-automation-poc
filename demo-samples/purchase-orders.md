# Demo purchase orders

*Content for the 30 demo PO PDFs, generated from `scripts/demo-samples/purchase_orders.py`. Every amount is calculated by that script and every expected flag is checked against the app's own line-check rules (`--check`). Edit the script, not this file.*

**15 orders are correct** and can be accepted as they are. **15 orders contain intentional errors**, each with the flags it raises and how to resolve them in the app.

## Contents

1. [Before the demo: master data](#master-data)
2. [Order index](#order-index)
3. [Find an order by issue](#find-an-order-by-issue)
4. [Correct orders (1–15)](#correct-orders)
5. [Orders with errors (16–30)](#orders-with-errors)

The PDFs are in `1-correct/` (orders 01–15) and `2-with-errors/` (orders 16–30), named by order number and customer, for example `2-with-errors/PO-30_Vardhan_Auto_Components.pdf`. Regenerate them with `scripts/demo-samples/render_pdfs.py`.

## Master data

Enter these on the Products and Customers screens before a demo; the correct orders rely on them exactly. Nilgiri Woodcraft Industries, GreenVolt Energy Systems Pvt. Ltd., Deccan Metal Finishers, Indus Metalworks Pvt. Ltd. also send orders but are deliberately **not** entered: they demonstrate *New customer*.

### Products

| SKU | Name | Unit | Units per shipper | List price (₹) | Discount slabs |
|---|---|---|---|---|---|
| L243-50 | LOCTITE 243 Threadlocker, Medium Strength, 50 ml | Bottle | 10 | 850.00 | 50–99: 3%; 100 and above: 5% |
| L270-50 | LOCTITE 270 Threadlocker, High Strength, 50 ml | Bottle | 10 | 900.00 | — |
| L638-50 | LOCTITE 638 Retaining Compound, 50 ml | Bottle | 10 | 950.00 | 50 and above: 4% |
| L401-20 | LOCTITE 401 Instant Adhesive, 20 g | Tube | 20 | 420.00 | 100–199: 5%; 200 and above: 8% |
| L5900-300 | LOCTITE SI 5900 Flange Sealant, 300 ml | Cartridge | 12 | 1,180.00 | — |
| L7063-400 | LOCTITE SF 7063 Parts Cleaner, 400 ml aerosol | Can | 12 | 520.00 | 96 and above: 6% |
| T9120-310 | TEROSON MS 9120 SF Sealant and Adhesive, 310 ml | Cartridge | 12 | 690.00 | 48 and above: 5% |
| BC750-20 | BONDERITE C-NE 750 Alkaline Cleaner, 20 kg | Can | 1 | 4,400.00 | 10 and above: 5% |

### Customers

| Customer | GSTIN | Contact email | Location name | Address (enter exactly as shown) |
|---|---|---|---|---|
| Vardhan Auto Components Pvt. Ltd. | 27AAACV4821K1Z3 | purchase@vardhanauto.in | Chakan Plant 2 *(default)* | Plant 2 Receiving Bay<br>Plot 42, Auto Components Park<br>Chakan, Pune, Maharashtra 410501 |
|  |  |  | Bhosari Plant | Stores, Gate 3<br>Plot 18, Bhosari Industrial Estate<br>Pune, Maharashtra 411026 |
| Kaveri Precision Engineering Pvt. Ltd. | 29AABCK7314M1Z8 | procurement@kaveriprecision.in | Peenya Works | Unit 3, Peenya Industrial Area Phase 2<br>Bengaluru, Karnataka 560058 |
| Prakash Electronics Manufacturing Ltd. | 33AAECP2209Q1Z1 | po@prakashelectronics.in | Sriperumbudur Plant | Building B, SIPCOT Industrial Park<br>Sriperumbudur, Tamil Nadu 602105 |
| Horizon Packaging Solutions LLP | 24AAJFH5530R1Z6 | buying@horizonpack.in | Sanand Unit | Shed 14, GIDC Estate<br>Sanand, Gujarat 382110 |
| Shakti Home Appliances Pvt. Ltd. | 09AACCS8812D1Z4 | purchase@shaktihome.in | Noida Factory | Plot C-56, Sector 63<br>Noida, Uttar Pradesh 201301 |
| Orion Pump Engineering Pvt. Ltd. | 33AAACO6631F1Z9 | stores@orionpumps.in | Kalapatti Works | SF No. 212, Kalapatti Road<br>Coimbatore, Tamil Nadu 641048 |

## Order index

| No. | PDF | PO number | Customer | Date | Lines | Grand total (₹) | Type | Issues |
|---|---|---|---|---|---|---|---|---|
| [01](#po-01) | [PDF](1-correct/PO-01_Vardhan_Auto_Components.pdf) | VAC/PO/26-27/0412 | Vardhan Auto Components Pvt. Ltd. | 01 Oct 2026 | 3 | 1,01,562.60 | Correct | — |
| [02](#po-02) | [PDF](1-correct/PO-02_Kaveri_Precision_Engineering.pdf) | KPE-PO-2610-018 | Kaveri Precision Engineering Pvt. Ltd. | 02 Oct 2026 | 2 | 88,358.40 | Correct | — |
| [03](#po-03) | [PDF](1-correct/PO-03_Prakash_Electronics_Manufacturing.pdf) | PEM/MM/2026/1187 | Prakash Electronics Manufacturing Ltd. | 03 Oct 2026 | 3 | 65,702.40 | Correct | — |
| [04](#po-04) | [PDF](1-correct/PO-04_Horizon_Packaging_Solutions_LLP.pdf) | HPS/PO/2026/0418 | Horizon Packaging Solutions LLP | 03 Oct 2026 | 2 | 1,07,672.64 | Correct | — |
| [05](#po-05) | [PDF](1-correct/PO-05_Shakti_Home_Appliances.pdf) | SHA/PUR/26/2291 | Shakti Home Appliances Pvt. Ltd. | 05 Oct 2026 | 3 | 84,582.40 | Correct | — |
| [06](#po-06) | [PDF](1-correct/PO-06_Orion_Pump_Engineering.pdf) | OPE/ST/26-27/0336 | Orion Pump Engineering Pvt. Ltd. | 06 Oct 2026 | 3 | 85,432.00 | Correct | — |
| [07](#po-07) | [PDF](1-correct/PO-07_Vardhan_Auto_Components.pdf) | VAC/PO/26-27/0430 | Vardhan Auto Components Pvt. Ltd. | 07 Oct 2026 | 2 | 1,37,765.00 | Correct | — |
| [08](#po-08) | [PDF](1-correct/PO-08_Kaveri_Precision_Engineering.pdf) | KPE-PO-2610-027 | Kaveri Precision Engineering Pvt. Ltd. | 08 Oct 2026 | 2 | 1,04,695.26 | Correct | — |
| [09](#po-09) | [PDF](1-correct/PO-09_Prakash_Electronics_Manufacturing.pdf) | PEM/MM/2026/1203 | Prakash Electronics Manufacturing Ltd. | 09 Oct 2026 | 2 | 1,21,280.40 | Correct | — |
| [10](#po-10) | [PDF](1-correct/PO-10_Horizon_Packaging_Solutions_LLP.pdf) | HPS/PO/2026/0431 | Horizon Packaging Solutions LLP | 10 Oct 2026 | 1 | 50,126.40 | Correct | — |
| [11](#po-11) | [PDF](1-correct/PO-11_Shakti_Home_Appliances.pdf) | SHA/PUR/26/2318 | Shakti Home Appliances Pvt. Ltd. | 12 Oct 2026 | 4 | 1,01,201.52 | Correct | — |
| [12](#po-12) | [PDF](1-correct/PO-12_Orion_Pump_Engineering.pdf) | OPE/ST/26-27/0351 | Orion Pump Engineering Pvt. Ltd. | 13 Oct 2026 | 2 | 65,354.30 | Correct | — |
| [13](#po-13) | [PDF](1-correct/PO-13_Vardhan_Auto_Components.pdf) | VAC/PO/26-27/0447 | Vardhan Auto Components Pvt. Ltd. | 14 Oct 2026 | 3 | 1,46,775.48 | Correct | — |
| [14](#po-14) | [PDF](1-correct/PO-14_Kaveri_Precision_Engineering.pdf) | KPE-PO-2610-041 | Kaveri Precision Engineering Pvt. Ltd. | 15 Oct 2026 | 2 | 1,06,152.80 | Correct | — |
| [15](#po-15) | [PDF](1-correct/PO-15_Prakash_Electronics_Mfg.pdf) | PEM/MM/2026/1219 | Prakash Electronics Mfg. Ltd. | 16 Oct 2026 | 2 | 1,00,182.00 | Correct | — |
| [16](#po-16) | [PDF](2-with-errors/PO-16_Kaveri_Precision_Engineering.pdf) | KPE-PO-2610-052 | Kaveri Precision Engineering Pvt. Ltd. | 16 Oct 2026 | 2 | 81,420.00 | Errors | Price mismatch |
| [17](#po-17) | [PDF](2-with-errors/PO-17_Prakash_Electronics_Manufacturing.pdf) | PEM/MM/2026/1231 | Prakash Electronics Manufacturing Ltd. | 17 Oct 2026 | 2 | 42,338.40 | Errors | Not supplied |
| [18](#po-18) | [PDF](2-with-errors/PO-18_Horizon_Packaging_Solutions_LLP.pdf) | HPS/PO/2026/0447 | Horizon Packaging Solutions LLP | 18 Oct 2026 | 2 | 32,780.40 | Errors | Not full shippers, Below one shipper |
| [19](#po-19) | [PDF](2-with-errors/PO-19_Shakti_Home_Appliances.pdf) | SHA/PUR/26/2344 | Shakti Home Appliances Pvt. Ltd. | 19 Oct 2026 | 2 | 19,824.00 | Errors | Unit differs, No price on PO |
| [20](#po-20) | [PDF](2-with-errors/PO-20_Nilgiri_Woodcraft_Industries.pdf) | NWI/PO/0093 | Nilgiri Woodcraft Industries | 20 Oct 2026 | 2 | 30,160.80 | Errors | New customer |
| [21](#po-21) | [PDF](2-with-errors/PO-21_Vardhan_Auto_Components.pdf) | VAC/PO/26-27/0459 | Vardhan Auto Components Pvt. Ltd. | 20 Oct 2026 | 2 | 50,126.40 | Errors | New delivery address, Price mismatch |
| [22](#po-22) | [PDF](2-with-errors/PO-22_Orion_Pump_Engineering.pdf) | OPE/ST/26-27/0368 | Orion Pump Engineering Pvt. Ltd. | 21 Oct 2026 | 2 | 41,890.00 | Errors | Missing product code, Price mismatch |
| [23](#po-23) | [PDF](2-with-errors/PO-23_GreenVolt_Energy_Systems.pdf) | GVE/SCM/26/0715 | GreenVolt Energy Systems Pvt. Ltd. | 22 Oct 2026 | 2 | 1,12,218.00 | Errors | New customer, Not supplied, Not full shippers |
| [24](#po-24) | [PDF](2-with-errors/PO-24_Kaveri_Precision_Engineering.pdf) | KPE-PO-2610-066 | Kaveri Precision Engineering Pvt. Ltd. | 23 Oct 2026 | 2 | 1,51,783.40 | Errors | Price mismatch |
| [25](#po-25) | [PDF](2-with-errors/PO-25_Prakash_Electronics_Manufacturing.pdf) | PEM/MM/2026/1248 | Prakash Electronics Manufacturing Ltd. | 24 Oct 2026 | 2 | 25,865.60 | Errors | Below one shipper, Unit differs |
| [26](#po-26) | [PDF](2-with-errors/PO-26_Deccan_Metal_Finishers.pdf) | DMF/PO/26/0148 | Deccan Metal Finishers | 25 Oct 2026 | 2 | 36,957.60 | Errors | New customer, Price mismatch |
| [27](#po-27) | [PDF](2-with-errors/PO-27_Horizon_Packaging_Solutions_LLP.pdf) | HPS/PO/2026/0418 | Horizon Packaging Solutions LLP | 26 Oct 2026 | 3 | 1,07,672.64 | Errors | No price on PO, Duplicate PO number |
| [28](#po-28) | [PDF](2-with-errors/PO-28_Shakti_Home_Appliances.pdf) | SHA/PUR/26/2371 | Shakti Home Appliances Pvt. Ltd. | 27 Oct 2026 | 3 | 89,532.50 | Errors | Not supplied, Not full shippers, Unit differs |
| [29](#po-29) | [PDF](2-with-errors/PO-29_Indus_Metalworks.pdf) | IMW/PUR/26-27/0057 | Indus Metalworks Pvt. Ltd. | 28 Oct 2026 | 2 | 43,660.00 | Errors | New customer, Missing product code |
| [30](#po-30) | [PDF](2-with-errors/PO-30_Vardhan_Auto_Components.pdf) | VAC/PO/26-27/0471 | Vardhan Auto Components Pvt. Ltd. | 29 Oct 2026 | 4 | 64,312.95 | Errors | Price mismatch, Not full shippers, No price on PO, Below one shipper |

## Find an order by issue

| Issue | Blocks Accept? | Orders |
|---|---|---|
| Price mismatch | Yes | [16](#po-16), [21](#po-21), [22](#po-22), [24](#po-24), [26](#po-26), [30](#po-30) |
| No price on PO | Yes | [19](#po-19), [27](#po-27), [30](#po-30) |
| Not supplied | Yes | [17](#po-17), [23](#po-23), [28](#po-28) |
| Missing product code | Yes | [22](#po-22), [29](#po-29) |
| Not full shippers | No — warning | [18](#po-18), [23](#po-23), [28](#po-28), [30](#po-30) |
| Below one shipper | No — warning | [18](#po-18), [25](#po-25), [30](#po-30) |
| Unit differs | No — warning | [19](#po-19), [25](#po-25), [28](#po-28) |
| New customer | Yes | [20](#po-20), [23](#po-23), [26](#po-26), [29](#po-29) |
| New delivery address | Yes | [21](#po-21) |
| Duplicate PO number | Confirmation | [27](#po-27) |

## Correct orders

Each of these matches the master data: line prices already include any slab discount, quantities are in full shippers, units are the product's unit and the delivery address is the customer's saved address. Upload, check that no flag is raised, and accept.

<a id="po-01"></a>
### 01 · VAC/PO/26-27/0412 · Vardhan Auto Components Pvt. Ltd.

*Regular monthly order for the Chakan assembly line; slab price on LOCTITE 243 already applied.*  
PDF: [`1-correct/PO-01_Vardhan_Auto_Components.pdf`](1-correct/PO-01_Vardhan_Auto_Components.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | VAC/PO/26-27/0412 |
| PO date (`po_date`) | 01 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 12 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Vardhan Auto Components Pvt. Ltd.**<br>Plot 18, Bhosari Industrial Estate<br>Pune, Maharashtra 411026<br>GSTIN 27AAACV4821K1Z3 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Vardhan Auto Components Pvt. Ltd.**<br>Plot 18, Bhosari Industrial Estate<br>Pune, Maharashtra 411026 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Chakan Plant 2**<br>Plant 2 Receiving Bay<br>Plot 42, Auto Components Park<br>Chakan, Pune, Maharashtra 410501 |
| Contact email (sender for Gmail demos) | purchase@vardhanauto.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | L243-50 | LOCTITE 243 Threadlocker, Medium Strength | 35069190 | 60 | Bottle | 50 ml | 824.50 | 18 | 49,470.00 |
| 2 | L638-50 | LOCTITE 638 Retaining Compound | 35069190 | 20 | Bottle | 50 ml | 950.00 | 18 | 19,000.00 |
| 3 | BC750-20 | BONDERITE C-NE 750 Alkaline Cleaner | 34029099 | 4 | Can | 20 kg | 4,400.00 | 18 | 17,600.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 86,070.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 15,492.60 |
| **Grand total (`grand_total`)** | **1,01,562.60** |

**Payment terms:** Net 45 days from receipt of goods. Payment by RTGS against original invoice and delivery challan.  
**Delivery instructions:** Deliver to Plant 2 Receiving Bay between 09:00 and 16:00, Monday to Saturday.  
**Notes:** Supply in sealed original packs with batch number and expiry date on every unit.

[Back to the order index](#order-index)

<a id="po-02"></a>
### 02 · KPE-PO-2610-018 · Kaveri Precision Engineering Pvt. Ltd.

*Instant adhesive for the fixture line, ordered in full shippers of 20 at the 5% slab.*  
PDF: [`1-correct/PO-02_Kaveri_Precision_Engineering.pdf`](1-correct/PO-02_Kaveri_Precision_Engineering.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | KPE-PO-2610-018 |
| PO date (`po_date`) | 02 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 09 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Kaveri Precision Engineering Pvt. Ltd.**<br>No. 41, 2nd Main, Peenya Industrial Area Phase 2<br>Bengaluru, Karnataka 560058<br>GSTIN 29AABCK7314M1Z8 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Kaveri Precision Engineering Pvt. Ltd.**<br>No. 41, 2nd Main, Peenya Industrial Area Phase 2<br>Bengaluru, Karnataka 560058 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Peenya Works**<br>Unit 3, Peenya Industrial Area Phase 2<br>Bengaluru, Karnataka 560058 |
| Contact email (sender for Gmail demos) | procurement@kaveriprecision.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | L401-20 | LOCTITE 401 Instant Adhesive | 35069190 | 120 | Tube | 20 g | 399.00 | 18 | 47,880.00 |
| 2 | L270-50 | LOCTITE 270 Threadlocker, High Strength | 35069190 | 30 | Bottle | 50 ml | 900.00 | 18 | 27,000.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 74,880.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 13,478.40 |
| **Grand total (`grand_total`)** | **88,358.40** |

**Payment terms:** Net 30 days from the date of invoice. Payment by NEFT/RTGS; quote the PO number on the invoice.  
**Delivery instructions:** Unload at Unit 3 stores. Carry a copy of the PO with the delivery challan.  
**Notes:** Certificate of analysis required for each batch.

[Back to the order index](#order-index)

<a id="po-03"></a>
### 03 · PEM/MM/2026/1187 · Prakash Electronics Manufacturing Ltd.

*Cleaner and sealants for the enclosure assembly cell.*  
PDF: [`1-correct/PO-03_Prakash_Electronics_Manufacturing.pdf`](1-correct/PO-03_Prakash_Electronics_Manufacturing.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | PEM/MM/2026/1187 |
| PO date (`po_date`) | 03 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 14 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Prakash Electronics Manufacturing Ltd.**<br>14, Mount Road, Teynampet<br>Chennai, Tamil Nadu 600018<br>GSTIN 33AAECP2209Q1Z1 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Prakash Electronics Manufacturing Ltd.**<br>14, Mount Road, Teynampet<br>Chennai, Tamil Nadu 600018 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Sriperumbudur Plant**<br>Building B, SIPCOT Industrial Park<br>Sriperumbudur, Tamil Nadu 602105 |
| Contact email (sender for Gmail demos) | po@prakashelectronics.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | L7063-400 | LOCTITE SF 7063 Parts Cleaner | 34029099 | 48 | Can | 400 ml aerosol | 520.00 | 18 | 24,960.00 |
| 2 | T9120-310 | TEROSON MS 9120 SF Sealant and Adhesive | 32141000 | 24 | Cartridge | 310 ml | 690.00 | 18 | 16,560.00 |
| 3 | L5900-300 | LOCTITE SI 5900 Flange Sealant | 32141000 | 12 | Cartridge | 300 ml | 1,180.00 | 18 | 14,160.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 55,680.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 10,022.40 |
| **Grand total (`grand_total`)** | **65,702.40** |

**Payment terms:** Net 60 days from the date of invoice. Payment through the vendor portal.  
**Delivery instructions:** Gate entry at SIPCOT Building B. Aerosol cans to be packed and labelled as per transport rules.  
**Notes:** Vendor code HN-0457. Mention the vendor code on all documents.

[Back to the order index](#order-index)

<a id="po-04"></a>
### 04 · HPS/PO/2026/0418 · Horizon Packaging Solutions LLP

*Sealant for the carton line; 96 cartridges qualifies for the 5% slab.*  
PDF: [`1-correct/PO-04_Horizon_Packaging_Solutions_LLP.pdf`](1-correct/PO-04_Horizon_Packaging_Solutions_LLP.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | HPS/PO/2026/0418 |
| PO date (`po_date`) | 03 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 13 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Horizon Packaging Solutions LLP**<br>702, Shapath Hexa, S. G. Highway<br>Ahmedabad, Gujarat 380054<br>GSTIN 24AAJFH5530R1Z6 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Horizon Packaging Solutions LLP**<br>702, Shapath Hexa, S. G. Highway<br>Ahmedabad, Gujarat 380054 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Sanand Unit**<br>Shed 14, GIDC Estate<br>Sanand, Gujarat 382110 |
| Contact email (sender for Gmail demos) | buying@horizonpack.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | T9120-310 | TEROSON MS 9120 SF Sealant and Adhesive | 32141000 | 96 | Cartridge | 310 ml | 655.50 | 18 | 62,928.00 |
| 2 | L5900-300 | LOCTITE SI 5900 Flange Sealant | 32141000 | 24 | Cartridge | 300 ml | 1,180.00 | 18 | 28,320.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 91,248.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 16,424.64 |
| **Grand total (`grand_total`)** | **1,07,672.64** |

**Payment terms:** Net 45 days from receipt of goods. Payment by RTGS against original invoice and delivery challan.  
**Delivery instructions:** Deliver to Shed 14, GIDC Sanand. Unloading 10:00 to 17:00.  
**Notes:** Delivery against this PO only; partial deliveries need prior approval.

[Back to the order index](#order-index)

<a id="po-05"></a>
### 05 · SHA/PUR/26/2291 · Shakti Home Appliances Pvt. Ltd.

*Mixed maintenance order below every slab, so list prices apply.*  
PDF: [`1-correct/PO-05_Shakti_Home_Appliances.pdf`](1-correct/PO-05_Shakti_Home_Appliances.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | SHA/PUR/26/2291 |
| PO date (`po_date`) | 05 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 15 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Shakti Home Appliances Pvt. Ltd.**<br>C-56, Sector 63<br>Noida, Uttar Pradesh 201301<br>GSTIN 09AACCS8812D1Z4 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Shakti Home Appliances Pvt. Ltd.**<br>C-56, Sector 63<br>Noida, Uttar Pradesh 201301 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Noida Factory**<br>Plot C-56, Sector 63<br>Noida, Uttar Pradesh 201301 |
| Contact email (sender for Gmail demos) | purchase@shaktihome.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | L243-50 | LOCTITE 243 Threadlocker, Medium Strength | 35069190 | 40 | Bottle | 50 ml | 850.00 | 18 | 34,000.00 |
| 2 | L401-20 | LOCTITE 401 Instant Adhesive | 35069190 | 60 | Tube | 20 g | 420.00 | 18 | 25,200.00 |
| 3 | L7063-400 | LOCTITE SF 7063 Parts Cleaner | 34029099 | 24 | Can | 400 ml aerosol | 520.00 | 18 | 12,480.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 71,680.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 12,902.40 |
| **Grand total (`grand_total`)** | **84,582.40** |

**Payment terms:** Net 30 days from the date of invoice. Payment by NEFT/RTGS; quote the PO number on the invoice.  
**Delivery instructions:** Deliver to the Noida Factory stores. Call the stores supervisor on arrival.  
**Notes:** Material safety data sheets to accompany the first delivery.

[Back to the order index](#order-index)

<a id="po-06"></a>
### 06 · OPE/ST/26-27/0336 · Orion Pump Engineering Pvt. Ltd.

*Exactly 50 bottles of LOCTITE 638: the first quantity of the 4% slab.*  
PDF: [`1-correct/PO-06_Orion_Pump_Engineering.pdf`](1-correct/PO-06_Orion_Pump_Engineering.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | OPE/ST/26-27/0336 |
| PO date (`po_date`) | 06 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 16 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Orion Pump Engineering Pvt. Ltd.**<br>212, Avinashi Road, Peelamedu<br>Coimbatore, Tamil Nadu 641004<br>GSTIN 33AAACO6631F1Z9 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Orion Pump Engineering Pvt. Ltd.**<br>212, Avinashi Road, Peelamedu<br>Coimbatore, Tamil Nadu 641004 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Kalapatti Works**<br>SF No. 212, Kalapatti Road<br>Coimbatore, Tamil Nadu 641048 |
| Contact email (sender for Gmail demos) | stores@orionpumps.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | L638-50 | LOCTITE 638 Retaining Compound | 35069190 | 50 | Bottle | 50 ml | 912.00 | 18 | 45,600.00 |
| 2 | L270-50 | LOCTITE 270 Threadlocker, High Strength | 35069190 | 20 | Bottle | 50 ml | 900.00 | 18 | 18,000.00 |
| 3 | BC750-20 | BONDERITE C-NE 750 Alkaline Cleaner | 34029099 | 2 | Can | 20 kg | 4,400.00 | 18 | 8,800.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 72,400.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 13,032.00 |
| **Grand total (`grand_total`)** | **85,432.00** |

**Payment terms:** 50% advance with the order confirmation, balance within 15 days of delivery.  
**Delivery instructions:** Deliver to Kalapatti Works, Bay 4. Forklift available.  
**Notes:** Pump shaft assembly consumables. Batch traceability required.

[Back to the order index](#order-index)

<a id="po-07"></a>
### 07 · VAC/PO/26-27/0430 · Vardhan Auto Components Pvt. Ltd.

*Same customer, second delivery address; 100 bottles reach the 5% slab exactly.*  
PDF: [`1-correct/PO-07_Vardhan_Auto_Components.pdf`](1-correct/PO-07_Vardhan_Auto_Components.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | VAC/PO/26-27/0430 |
| PO date (`po_date`) | 07 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 17 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Vardhan Auto Components Pvt. Ltd.**<br>Plot 18, Bhosari Industrial Estate<br>Pune, Maharashtra 411026<br>GSTIN 27AAACV4821K1Z3 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Vardhan Auto Components Pvt. Ltd.**<br>Plot 18, Bhosari Industrial Estate<br>Pune, Maharashtra 411026 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Bhosari Plant**<br>Stores, Gate 3<br>Plot 18, Bhosari Industrial Estate<br>Pune, Maharashtra 411026 |
| Contact email (sender for Gmail demos) | purchase@vardhanauto.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | L270-50 | LOCTITE 270 Threadlocker, High Strength | 35069190 | 40 | Bottle | 50 ml | 900.00 | 18 | 36,000.00 |
| 2 | L243-50 | LOCTITE 243 Threadlocker, Medium Strength | 35069190 | 100 | Bottle | 50 ml | 807.50 | 18 | 80,750.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 1,16,750.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 21,015.00 |
| **Grand total (`grand_total`)** | **1,37,765.00** |

**Payment terms:** Net 45 days from receipt of goods. Payment by RTGS against original invoice and delivery challan.  
**Delivery instructions:** Deliver to Bhosari Plant, Stores Gate 3. Weekdays only.  
**Notes:** Quarterly stock for the Bhosari machining shop.

[Back to the order index](#order-index)

<a id="po-08"></a>
### 08 · KPE-PO-2610-027 · Kaveri Precision Engineering Pvt. Ltd.

*Two slab boundaries at once: 10 cans of cleaner and 96 aerosol cans.*  
PDF: [`1-correct/PO-08_Kaveri_Precision_Engineering.pdf`](1-correct/PO-08_Kaveri_Precision_Engineering.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | KPE-PO-2610-027 |
| PO date (`po_date`) | 08 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 15 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Kaveri Precision Engineering Pvt. Ltd.**<br>No. 41, 2nd Main, Peenya Industrial Area Phase 2<br>Bengaluru, Karnataka 560058<br>GSTIN 29AABCK7314M1Z8 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Kaveri Precision Engineering Pvt. Ltd.**<br>No. 41, 2nd Main, Peenya Industrial Area Phase 2<br>Bengaluru, Karnataka 560058 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Peenya Works**<br>Unit 3, Peenya Industrial Area Phase 2<br>Bengaluru, Karnataka 560058 |
| Contact email (sender for Gmail demos) | procurement@kaveriprecision.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | BC750-20 | BONDERITE C-NE 750 Alkaline Cleaner | 34029099 | 10 | Can | 20 kg | 4,180.00 | 18 | 41,800.00 |
| 2 | L7063-400 | LOCTITE SF 7063 Parts Cleaner | 34029099 | 96 | Can | 400 ml aerosol | 488.80 | 18 | 46,924.80 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 88,724.80 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 15,970.46 |
| **Grand total (`grand_total`)** | **1,04,695.26** |

**Payment terms:** Net 30 days from the date of invoice. Payment by NEFT/RTGS; quote the PO number on the invoice.  
**Delivery instructions:** Unload at Unit 3 stores. Cans to be palletised.  
**Notes:** Pre-treatment line restocking.

[Back to the order index](#order-index)

<a id="po-09"></a>
### 09 · PEM/MM/2026/1203 · Prakash Electronics Manufacturing Ltd.

*200 tubes reach the 8% top slab of LOCTITE 401.*  
PDF: [`1-correct/PO-09_Prakash_Electronics_Manufacturing.pdf`](1-correct/PO-09_Prakash_Electronics_Manufacturing.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | PEM/MM/2026/1203 |
| PO date (`po_date`) | 09 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 20 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Prakash Electronics Manufacturing Ltd.**<br>14, Mount Road, Teynampet<br>Chennai, Tamil Nadu 600018<br>GSTIN 33AAECP2209Q1Z1 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Prakash Electronics Manufacturing Ltd.**<br>14, Mount Road, Teynampet<br>Chennai, Tamil Nadu 600018 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Sriperumbudur Plant**<br>Building B, SIPCOT Industrial Park<br>Sriperumbudur, Tamil Nadu 602105 |
| Contact email (sender for Gmail demos) | po@prakashelectronics.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | L401-20 | LOCTITE 401 Instant Adhesive | 35069190 | 200 | Tube | 20 g | 386.40 | 18 | 77,280.00 |
| 2 | L243-50 | LOCTITE 243 Threadlocker, Medium Strength | 35069190 | 30 | Bottle | 50 ml | 850.00 | 18 | 25,500.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 1,02,780.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 18,500.40 |
| **Grand total (`grand_total`)** | **1,21,280.40** |

**Payment terms:** Net 60 days from the date of invoice. Payment through the vendor portal.  
**Delivery instructions:** Gate entry at SIPCOT Building B. Delivery before 15:00.  
**Notes:** Vendor code HN-0457. Mention the vendor code on all documents.

[Back to the order index](#order-index)

<a id="po-10"></a>
### 10 · HPS/PO/2026/0431 · Horizon Packaging Solutions LLP

*One line, three shippers of flange sealant.*  
PDF: [`1-correct/PO-10_Horizon_Packaging_Solutions_LLP.pdf`](1-correct/PO-10_Horizon_Packaging_Solutions_LLP.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | HPS/PO/2026/0431 |
| PO date (`po_date`) | 10 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 20 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Horizon Packaging Solutions LLP**<br>702, Shapath Hexa, S. G. Highway<br>Ahmedabad, Gujarat 380054<br>GSTIN 24AAJFH5530R1Z6 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Horizon Packaging Solutions LLP**<br>702, Shapath Hexa, S. G. Highway<br>Ahmedabad, Gujarat 380054 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Sanand Unit**<br>Shed 14, GIDC Estate<br>Sanand, Gujarat 382110 |
| Contact email (sender for Gmail demos) | buying@horizonpack.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | L5900-300 | LOCTITE SI 5900 Flange Sealant | 32141000 | 36 | Cartridge | 300 ml | 1,180.00 | 18 | 42,480.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 42,480.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 7,646.40 |
| **Grand total (`grand_total`)** | **50,126.40** |

**Payment terms:** Net 45 days from receipt of goods. Payment by RTGS against original invoice and delivery challan.  
**Delivery instructions:** Deliver to Shed 14, GIDC Sanand.  
**Notes:** Single-item order for the gearbox sealing line.

[Back to the order index](#order-index)

<a id="po-11"></a>
### 11 · SHA/PUR/26/2318 · Shakti Home Appliances Pvt. Ltd.

*Four lines, all in full shippers, one at a slab price.*  
PDF: [`1-correct/PO-11_Shakti_Home_Appliances.pdf`](1-correct/PO-11_Shakti_Home_Appliances.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | SHA/PUR/26/2318 |
| PO date (`po_date`) | 12 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 22 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Shakti Home Appliances Pvt. Ltd.**<br>C-56, Sector 63<br>Noida, Uttar Pradesh 201301<br>GSTIN 09AACCS8812D1Z4 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Shakti Home Appliances Pvt. Ltd.**<br>C-56, Sector 63<br>Noida, Uttar Pradesh 201301 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Noida Factory**<br>Plot C-56, Sector 63<br>Noida, Uttar Pradesh 201301 |
| Contact email (sender for Gmail demos) | purchase@shaktihome.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | T9120-310 | TEROSON MS 9120 SF Sealant and Adhesive | 32141000 | 48 | Cartridge | 310 ml | 655.50 | 18 | 31,464.00 |
| 2 | L638-50 | LOCTITE 638 Retaining Compound | 35069190 | 30 | Bottle | 50 ml | 950.00 | 18 | 28,500.00 |
| 3 | L270-50 | LOCTITE 270 Threadlocker, High Strength | 35069190 | 10 | Bottle | 50 ml | 900.00 | 18 | 9,000.00 |
| 4 | L401-20 | LOCTITE 401 Instant Adhesive | 35069190 | 40 | Tube | 20 g | 420.00 | 18 | 16,800.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 85,764.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 15,437.52 |
| **Grand total (`grand_total`)** | **1,01,201.52** |

**Payment terms:** Net 30 days from the date of invoice. Payment by NEFT/RTGS; quote the PO number on the invoice.  
**Delivery instructions:** Deliver to the Noida Factory stores. Call the stores supervisor on arrival.  
**Notes:** Annual maintenance shutdown stock.

[Back to the order index](#order-index)

<a id="po-12"></a>
### 12 · OPE/ST/26-27/0351 · Orion Pump Engineering Pvt. Ltd.

*Threadlocker at the first 3% slab.*  
PDF: [`1-correct/PO-12_Orion_Pump_Engineering.pdf`](1-correct/PO-12_Orion_Pump_Engineering.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | OPE/ST/26-27/0351 |
| PO date (`po_date`) | 13 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 23 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Orion Pump Engineering Pvt. Ltd.**<br>212, Avinashi Road, Peelamedu<br>Coimbatore, Tamil Nadu 641004<br>GSTIN 33AAACO6631F1Z9 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Orion Pump Engineering Pvt. Ltd.**<br>212, Avinashi Road, Peelamedu<br>Coimbatore, Tamil Nadu 641004 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Kalapatti Works**<br>SF No. 212, Kalapatti Road<br>Coimbatore, Tamil Nadu 641048 |
| Contact email (sender for Gmail demos) | stores@orionpumps.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | L243-50 | LOCTITE 243 Threadlocker, Medium Strength | 35069190 | 50 | Bottle | 50 ml | 824.50 | 18 | 41,225.00 |
| 2 | L5900-300 | LOCTITE SI 5900 Flange Sealant | 32141000 | 12 | Cartridge | 300 ml | 1,180.00 | 18 | 14,160.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 55,385.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 9,969.30 |
| **Grand total (`grand_total`)** | **65,354.30** |

**Payment terms:** 50% advance with the order confirmation, balance within 15 days of delivery.  
**Delivery instructions:** Deliver to Kalapatti Works, Bay 4.  
**Notes:** Pump casing sealing.

[Back to the order index](#order-index)

<a id="po-13"></a>
### 13 · VAC/PO/26-27/0447 · Vardhan Auto Components Pvt. Ltd.

*Large consumables order for Chakan, two lines at slab prices.*  
PDF: [`1-correct/PO-13_Vardhan_Auto_Components.pdf`](1-correct/PO-13_Vardhan_Auto_Components.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | VAC/PO/26-27/0447 |
| PO date (`po_date`) | 14 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 26 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Vardhan Auto Components Pvt. Ltd.**<br>Plot 18, Bhosari Industrial Estate<br>Pune, Maharashtra 411026<br>GSTIN 27AAACV4821K1Z3 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Vardhan Auto Components Pvt. Ltd.**<br>Plot 18, Bhosari Industrial Estate<br>Pune, Maharashtra 411026 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Chakan Plant 2**<br>Plant 2 Receiving Bay<br>Plot 42, Auto Components Park<br>Chakan, Pune, Maharashtra 410501 |
| Contact email (sender for Gmail demos) | purchase@vardhanauto.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | L7063-400 | LOCTITE SF 7063 Parts Cleaner | 34029099 | 120 | Can | 400 ml aerosol | 488.80 | 18 | 58,656.00 |
| 2 | T9120-310 | TEROSON MS 9120 SF Sealant and Adhesive | 32141000 | 60 | Cartridge | 310 ml | 655.50 | 18 | 39,330.00 |
| 3 | BC750-20 | BONDERITE C-NE 750 Alkaline Cleaner | 34029099 | 6 | Can | 20 kg | 4,400.00 | 18 | 26,400.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 1,24,386.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 22,389.48 |
| **Grand total (`grand_total`)** | **1,46,775.48** |

**Payment terms:** Net 45 days from receipt of goods. Payment by RTGS against original invoice and delivery challan.  
**Delivery instructions:** Deliver to Plant 2 Receiving Bay between 09:00 and 16:00, Monday to Saturday.  
**Notes:** Supply in sealed original packs with batch number and expiry date on every unit.

[Back to the order index](#order-index)

<a id="po-14"></a>
### 14 · KPE-PO-2610-041 · Kaveri Precision Engineering Pvt. Ltd.

*Retaining compound at the 4% slab.*  
PDF: [`1-correct/PO-14_Kaveri_Precision_Engineering.pdf`](1-correct/PO-14_Kaveri_Precision_Engineering.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | KPE-PO-2610-041 |
| PO date (`po_date`) | 15 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 22 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Kaveri Precision Engineering Pvt. Ltd.**<br>No. 41, 2nd Main, Peenya Industrial Area Phase 2<br>Bengaluru, Karnataka 560058<br>GSTIN 29AABCK7314M1Z8 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Kaveri Precision Engineering Pvt. Ltd.**<br>No. 41, 2nd Main, Peenya Industrial Area Phase 2<br>Bengaluru, Karnataka 560058 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Peenya Works**<br>Unit 3, Peenya Industrial Area Phase 2<br>Bengaluru, Karnataka 560058 |
| Contact email (sender for Gmail demos) | procurement@kaveriprecision.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | L638-50 | LOCTITE 638 Retaining Compound | 35069190 | 80 | Bottle | 50 ml | 912.00 | 18 | 72,960.00 |
| 2 | L243-50 | LOCTITE 243 Threadlocker, Medium Strength | 35069190 | 20 | Bottle | 50 ml | 850.00 | 18 | 17,000.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 89,960.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 16,192.80 |
| **Grand total (`grand_total`)** | **1,06,152.80** |

**Payment terms:** Net 30 days from the date of invoice. Payment by NEFT/RTGS; quote the PO number on the invoice.  
**Delivery instructions:** Unload at Unit 3 stores.  
**Notes:** Bearing fitment line.

[Back to the order index](#order-index)

<a id="po-15"></a>
### 15 · PEM/MM/2026/1219 · Prakash Electronics Mfg. Ltd.

*The customer abbreviates its own name; the GSTIN still identifies it.*  
PDF: [`1-correct/PO-15_Prakash_Electronics_Mfg.pdf`](1-correct/PO-15_Prakash_Electronics_Mfg.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | PEM/MM/2026/1219 |
| PO date (`po_date`) | 16 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 27 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Prakash Electronics Mfg. Ltd.**<br>14, Mount Road, Teynampet<br>Chennai, Tamil Nadu 600018<br>GSTIN 33AAECP2209Q1Z1 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Prakash Electronics Mfg. Ltd.**<br>14, Mount Road, Teynampet<br>Chennai, Tamil Nadu 600018 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Sriperumbudur Plant**<br>Building B, SIPCOT Industrial Park<br>Sriperumbudur, Tamil Nadu 602105 |
| Contact email (sender for Gmail demos) | po@prakashelectronics.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | L270-50 | LOCTITE 270 Threadlocker, High Strength | 35069190 | 50 | Bottle | 50 ml | 900.00 | 18 | 45,000.00 |
| 2 | L401-20 | LOCTITE 401 Instant Adhesive | 35069190 | 100 | Tube | 20 g | 399.00 | 18 | 39,900.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 84,900.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 15,282.00 |
| **Grand total (`grand_total`)** | **1,00,182.00** |

**Payment terms:** Net 60 days from the date of invoice. Payment through the vendor portal.  
**Delivery instructions:** Gate entry at SIPCOT Building B.  
**Notes:** Vendor code HN-0457.

[Back to the order index](#order-index)


## Orders with errors

Each of these contains the errors listed under *What the app should show*. Several orders combine issues so one upload shows more than one resolution.

<a id="po-16"></a>
### 16 · KPE-PO-2610-052 · Kaveri Precision Engineering Pvt. Ltd.

*The buyer used the list price and missed the 3% slab for 60 bottles.*  
PDF: [`2-with-errors/PO-16_Kaveri_Precision_Engineering.pdf`](2-with-errors/PO-16_Kaveri_Precision_Engineering.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | KPE-PO-2610-052 |
| PO date (`po_date`) | 16 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 23 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Kaveri Precision Engineering Pvt. Ltd.**<br>No. 41, 2nd Main, Peenya Industrial Area Phase 2<br>Bengaluru, Karnataka 560058<br>GSTIN 29AABCK7314M1Z8 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Kaveri Precision Engineering Pvt. Ltd.**<br>No. 41, 2nd Main, Peenya Industrial Area Phase 2<br>Bengaluru, Karnataka 560058 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Peenya Works**<br>Unit 3, Peenya Industrial Area Phase 2<br>Bengaluru, Karnataka 560058 |
| Contact email (sender for Gmail demos) | procurement@kaveriprecision.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | L243-50 | LOCTITE 243 Threadlocker, Medium Strength | 35069190 | 60 | Bottle | 50 ml | 850.00 | 18 | 51,000.00 |
| 2 | L270-50 | LOCTITE 270 Threadlocker, High Strength | 35069190 | 20 | Bottle | 50 ml | 900.00 | 18 | 18,000.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 69,000.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 12,420.00 |
| **Grand total (`grand_total`)** | **81,420.00** |

**Payment terms:** Net 30 days from the date of invoice. Payment by NEFT/RTGS; quote the PO number on the invoice.  
**Delivery instructions:** Unload at Unit 3 stores.  
**Notes:** Urgent requirement for the new fixture line.

**What the app should show**

- Line 1: Price mismatch

**How to resolve it**

- Line 1: Use our price (824.50) or Keep customer price.

[Back to the order index](#order-index)

<a id="po-17"></a>
### 17 · PEM/MM/2026/1231 · Prakash Electronics Manufacturing Ltd.

*LOCTITE 222 is not in our catalogue.*  
PDF: [`2-with-errors/PO-17_Prakash_Electronics_Manufacturing.pdf`](2-with-errors/PO-17_Prakash_Electronics_Manufacturing.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | PEM/MM/2026/1231 |
| PO date (`po_date`) | 17 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 28 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Prakash Electronics Manufacturing Ltd.**<br>14, Mount Road, Teynampet<br>Chennai, Tamil Nadu 600018<br>GSTIN 33AAECP2209Q1Z1 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Prakash Electronics Manufacturing Ltd.**<br>14, Mount Road, Teynampet<br>Chennai, Tamil Nadu 600018 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Sriperumbudur Plant**<br>Building B, SIPCOT Industrial Park<br>Sriperumbudur, Tamil Nadu 602105 |
| Contact email (sender for Gmail demos) | po@prakashelectronics.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | L222-50 | LOCTITE 222 Threadlocker, Low Strength | 35069190 | 30 | Bottle | 50 ml | 780.00 | 18 | 23,400.00 |
| 2 | L7063-400 | LOCTITE SF 7063 Parts Cleaner | 34029099 | 24 | Can | 400 ml aerosol | 520.00 | 18 | 12,480.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 35,880.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 6,458.40 |
| **Grand total (`grand_total`)** | **42,338.40** |

**Payment terms:** Net 60 days from the date of invoice. Payment through the vendor portal.  
**Delivery instructions:** Gate entry at SIPCOT Building B.  
**Notes:** Vendor code HN-0457.

**What the app should show**

- Line 1: Not supplied

**How to resolve it**

- Line 1: Map product to LOCTITE 243 (L243-50), or Remove line.

[Back to the order index](#order-index)

<a id="po-18"></a>
### 18 · HPS/PO/2026/0447 · Horizon Packaging Solutions LLP

*Quantities typed from consumption, not in shippers of 12.*  
PDF: [`2-with-errors/PO-18_Horizon_Packaging_Solutions_LLP.pdf`](2-with-errors/PO-18_Horizon_Packaging_Solutions_LLP.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | HPS/PO/2026/0447 |
| PO date (`po_date`) | 18 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 28 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Horizon Packaging Solutions LLP**<br>702, Shapath Hexa, S. G. Highway<br>Ahmedabad, Gujarat 380054<br>GSTIN 24AAJFH5530R1Z6 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Horizon Packaging Solutions LLP**<br>702, Shapath Hexa, S. G. Highway<br>Ahmedabad, Gujarat 380054 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Sanand Unit**<br>Shed 14, GIDC Estate<br>Sanand, Gujarat 382110 |
| Contact email (sender for Gmail demos) | buying@horizonpack.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | T9120-310 | TEROSON MS 9120 SF Sealant and Adhesive | 32141000 | 30 | Cartridge | 310 ml | 690.00 | 18 | 20,700.00 |
| 2 | L5900-300 | LOCTITE SI 5900 Flange Sealant | 32141000 | 6 | Cartridge | 300 ml | 1,180.00 | 18 | 7,080.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 27,780.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 5,000.40 |
| **Grand total (`grand_total`)** | **32,780.40** |

**Payment terms:** Net 45 days from receipt of goods. Payment by RTGS against original invoice and delivery challan.  
**Delivery instructions:** Deliver to Shed 14, GIDC Sanand.  
**Notes:** Top-up order for the carton line.

**What the app should show**

- Line 1: Not full shippers
- Line 2: Below one shipper

**How to resolve it**

- Line 1: Apply rounded quantity (24) or Keep as ordered.
- Line 2: Round up to one shipper (12), Keep as ordered, or Remove line.

[Back to the order index](#order-index)

<a id="po-19"></a>
### 19 · SHA/PUR/26/2344 · Shakti Home Appliances Pvt. Ltd.

*The buyer's ERP prints Nos instead of Tube, and one price was left blank.*  
PDF: [`2-with-errors/PO-19_Shakti_Home_Appliances.pdf`](2-with-errors/PO-19_Shakti_Home_Appliances.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | SHA/PUR/26/2344 |
| PO date (`po_date`) | 19 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 29 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Shakti Home Appliances Pvt. Ltd.**<br>C-56, Sector 63<br>Noida, Uttar Pradesh 201301<br>GSTIN 09AACCS8812D1Z4 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Shakti Home Appliances Pvt. Ltd.**<br>C-56, Sector 63<br>Noida, Uttar Pradesh 201301 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Noida Factory**<br>Plot C-56, Sector 63<br>Noida, Uttar Pradesh 201301 |
| Contact email (sender for Gmail demos) | purchase@shaktihome.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | L401-20 | LOCTITE 401 Instant Adhesive | 35069190 | 40 | Nos | 20 g | 420.00 | 18 | 16,800.00 |
| 2 | L243-50 | LOCTITE 243 Threadlocker, Medium Strength | 35069190 | 20 | Bottle | 50 ml | — | 18 | — |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 16,800.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 3,024.00 |
| **Grand total (`grand_total`)** | **19,824.00** |

**Payment terms:** Net 30 days from the date of invoice. Payment by NEFT/RTGS; quote the PO number on the invoice.  
**Delivery instructions:** Deliver to the Noida Factory stores.  
**Notes:** Price for line 2 to be confirmed by the supplier.

**What the app should show**

- Line 1: Unit differs
- Line 2: No price on PO

**How to resolve it**

- Line 1: Keep as ordered (40 tubes) or correct the unit.
- Line 2: Use our price (850).

[Back to the order index](#order-index)

<a id="po-20"></a>
### 20 · NWI/PO/0093 · Nilgiri Woodcraft Industries

*A new customer with a correct order.*  
PDF: [`2-with-errors/PO-20_Nilgiri_Woodcraft_Industries.pdf`](2-with-errors/PO-20_Nilgiri_Woodcraft_Industries.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | NWI/PO/0093 |
| PO date (`po_date`) | 20 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 02 Nov 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Nilgiri Woodcraft Industries**<br>88, Hebbal Industrial Area<br>Mysuru, Karnataka 570016<br>GSTIN 29AAFFN3307H1Z2 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Nilgiri Woodcraft Industries**<br>88, Hebbal Industrial Area<br>Mysuru, Karnataka 570016 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Hebbal Factory**<br>88, Hebbal Industrial Area<br>Mysuru, Karnataka 570016 |
| Contact email (sender for Gmail demos) | accounts@nilgiriwoodcraft.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | T9120-310 | TEROSON MS 9120 SF Sealant and Adhesive | 32141000 | 24 | Cartridge | 310 ml | 690.00 | 18 | 16,560.00 |
| 2 | L270-50 | LOCTITE 270 Threadlocker, High Strength | 35069190 | 10 | Bottle | 50 ml | 900.00 | 18 | 9,000.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 25,560.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 4,600.80 |
| **Grand total (`grand_total`)** | **30,160.80** |

**Payment terms:** 50% advance with the order confirmation, balance within 15 days of delivery.  
**Delivery instructions:** Deliver to 88, Hebbal Industrial Area, Mysuru. Unloading by hand.  
**Notes:** First order. Please register us as a customer and share your bank details.

**What the app should show**

- Request: New customer

**How to resolve it**

- Customer: Create customer from PO (its ship-to becomes the default address).

[Back to the order index](#order-index)

<a id="po-21"></a>
### 21 · VAC/PO/26-27/0459 · Vardhan Auto Components Pvt. Ltd.

*A known customer ships to a new warehouse and applied the 3% slab to only 40 bottles.*  
PDF: [`2-with-errors/PO-21_Vardhan_Auto_Components.pdf`](2-with-errors/PO-21_Vardhan_Auto_Components.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | VAC/PO/26-27/0459 |
| PO date (`po_date`) | 20 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 30 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Vardhan Auto Components Pvt. Ltd.**<br>Plot 18, Bhosari Industrial Estate<br>Pune, Maharashtra 411026<br>GSTIN 27AAACV4821K1Z3 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Vardhan Auto Components Pvt. Ltd.**<br>Plot 18, Bhosari Industrial Estate<br>Pune, Maharashtra 411026 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Talegaon Warehouse**<br>Finished Goods Warehouse<br>Gat No. 77, Talegaon MIDC Phase 2<br>Talegaon Dabhade, Pune, Maharashtra 410507 |
| Contact email (sender for Gmail demos) | purchase@vardhanauto.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | L243-50 | LOCTITE 243 Threadlocker, Medium Strength | 35069190 | 40 | Bottle | 50 ml | 824.50 | 18 | 32,980.00 |
| 2 | L638-50 | LOCTITE 638 Retaining Compound | 35069190 | 10 | Bottle | 50 ml | 950.00 | 18 | 9,500.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 42,480.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 7,646.40 |
| **Grand total (`grand_total`)** | **50,126.40** |

**Payment terms:** Net 45 days from receipt of goods. Payment by RTGS against original invoice and delivery challan.  
**Delivery instructions:** Deliver to the new finished goods warehouse at Talegaon.  
**Notes:** Our new warehouse; please update your records.

**What the app should show**

- Request: New delivery address
- Line 1: Price mismatch

**How to resolve it**

- Customer: Add address from PO.
- Line 1: Use our price (850) or Keep customer price.

[Back to the order index](#order-index)

<a id="po-22"></a>
### 22 · OPE/ST/26-27/0368 · Orion Pump Engineering Pvt. Ltd.

*One line describes the product without a code; the other uses last year's price of 935.*  
PDF: [`2-with-errors/PO-22_Orion_Pump_Engineering.pdf`](2-with-errors/PO-22_Orion_Pump_Engineering.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | OPE/ST/26-27/0368 |
| PO date (`po_date`) | 21 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 31 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Orion Pump Engineering Pvt. Ltd.**<br>212, Avinashi Road, Peelamedu<br>Coimbatore, Tamil Nadu 641004<br>GSTIN 33AAACO6631F1Z9 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Orion Pump Engineering Pvt. Ltd.**<br>212, Avinashi Road, Peelamedu<br>Coimbatore, Tamil Nadu 641004 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Kalapatti Works**<br>SF No. 212, Kalapatti Road<br>Coimbatore, Tamil Nadu 641048 |
| Contact email (sender for Gmail demos) | stores@orionpumps.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | — | Instant adhesive, general purpose, 20 g tube | 35069190 | 40 | Tube | 20 g | 420.00 | 18 | 16,800.00 |
| 2 | L638-50 | LOCTITE 638 Retaining Compound | 35069190 | 20 | Bottle | 50 ml | 935.00 | 18 | 18,700.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 35,500.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 6,390.00 |
| **Grand total (`grand_total`)** | **41,890.00** |

**Payment terms:** 50% advance with the order confirmation, balance within 15 days of delivery.  
**Delivery instructions:** Deliver to Kalapatti Works, Bay 4.  
**Notes:** Rates as per last purchase.

**What the app should show**

- Line 1: Missing product code
- Line 2: Price mismatch

**How to resolve it**

- Line 1: Map product to LOCTITE 401 (L401-20).
- Line 2: Use our price (950).

[Back to the order index](#order-index)

<a id="po-23"></a>
### 23 · GVE/SCM/26/0715 · GreenVolt Energy Systems Pvt. Ltd.

*New customer, a product we do not supply, and a quantity not in full shippers.*  
PDF: [`2-with-errors/PO-23_GreenVolt_Energy_Systems.pdf`](2-with-errors/PO-23_GreenVolt_Energy_Systems.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | GVE/SCM/26/0715 |
| PO date (`po_date`) | 22 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 05 Nov 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **GreenVolt Energy Systems Pvt. Ltd.**<br>Plot 9, IDA Pashamylaram<br>Sangareddy, Telangana 502307<br>GSTIN 36AAGCG5512J1Z7 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **GreenVolt Energy Systems Pvt. Ltd.**<br>Plot 9, IDA Pashamylaram<br>Sangareddy, Telangana 502307 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Pashamylaram Plant**<br>Plot 9, IDA Pashamylaram<br>Sangareddy, Telangana 502307 |
| Contact email (sender for Gmail demos) | scm@greenvolt.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | TRB-IX-10M | TEROSON RB IX Butyl Sealing Tape, 10 m roll | 40081190 | 50 | Roll | 10 m roll | 1,350.00 | 18 | 67,500.00 |
| 2 | T9120-310 | TEROSON MS 9120 SF Sealant and Adhesive | 32141000 | 40 | Cartridge | 310 ml | 690.00 | 18 | 27,600.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 95,100.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 17,118.00 |
| **Grand total (`grand_total`)** | **1,12,218.00** |

**Payment terms:** Net 30 days from the date of invoice. Payment by NEFT/RTGS; quote the PO number on the invoice.  
**Delivery instructions:** Deliver to Plot 9, IDA Pashamylaram. Prior appointment required.  
**Notes:** Solar panel frame sealing. New vendor registration in progress.

**What the app should show**

- Request: New customer
- Line 1: Not supplied
- Line 2: Not full shippers

**How to resolve it**

- Customer: Create customer from PO.
- Line 1: Remove line.
- Line 2: Apply rounded quantity (36) or Keep as ordered.

[Back to the order index](#order-index)

<a id="po-24"></a>
### 24 · KPE-PO-2610-066 · Kaveri Precision Engineering Pvt. Ltd.

*The old format: list prices on the lines and the volume discount only on the total.*  
PDF: [`2-with-errors/PO-24_Kaveri_Precision_Engineering.pdf`](2-with-errors/PO-24_Kaveri_Precision_Engineering.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | KPE-PO-2610-066 |
| PO date (`po_date`) | 23 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 30 Oct 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Kaveri Precision Engineering Pvt. Ltd.**<br>No. 41, 2nd Main, Peenya Industrial Area Phase 2<br>Bengaluru, Karnataka 560058<br>GSTIN 29AABCK7314M1Z8 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Kaveri Precision Engineering Pvt. Ltd.**<br>No. 41, 2nd Main, Peenya Industrial Area Phase 2<br>Bengaluru, Karnataka 560058 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Peenya Works**<br>Unit 3, Peenya Industrial Area Phase 2<br>Bengaluru, Karnataka 560058 |
| Contact email (sender for Gmail demos) | procurement@kaveriprecision.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | L243-50 | LOCTITE 243 Threadlocker, Medium Strength | 35069190 | 100 | Bottle | 50 ml | 850.00 | 18 | 85,000.00 |
| 2 | L401-20 | LOCTITE 401 Instant Adhesive | 35069190 | 120 | Tube | 20 g | 420.00 | 18 | 50,400.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 1,35,400.00 |
| Discount (`discount_amount`) | 6,770.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 23,153.40 |
| **Grand total (`grand_total`)** | **1,51,783.40** |

**Payment terms:** Net 30 days from the date of invoice. Payment by NEFT/RTGS; quote the PO number on the invoice.  
**Delivery instructions:** Unload at Unit 3 stores.  
**Notes:** Volume discount applied on the total as agreed.

**What the app should show**

- Line 1: Price mismatch
- Line 2: Price mismatch

**How to resolve it**

- Lines 1 and 2: Use our price (807.50 and 399); the totals then match the PO's net amount.

[Back to the order index](#order-index)

<a id="po-25"></a>
### 25 · PEM/MM/2026/1248 · Prakash Electronics Manufacturing Ltd.

*A small quantity below one shipper, and cans ordered as Nos.*  
PDF: [`2-with-errors/PO-25_Prakash_Electronics_Manufacturing.pdf`](2-with-errors/PO-25_Prakash_Electronics_Manufacturing.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | PEM/MM/2026/1248 |
| PO date (`po_date`) | 24 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 04 Nov 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Prakash Electronics Manufacturing Ltd.**<br>14, Mount Road, Teynampet<br>Chennai, Tamil Nadu 600018<br>GSTIN 33AAECP2209Q1Z1 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Prakash Electronics Manufacturing Ltd.**<br>14, Mount Road, Teynampet<br>Chennai, Tamil Nadu 600018 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Sriperumbudur Plant**<br>Building B, SIPCOT Industrial Park<br>Sriperumbudur, Tamil Nadu 602105 |
| Contact email (sender for Gmail demos) | po@prakashelectronics.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | L5900-300 | LOCTITE SI 5900 Flange Sealant | 32141000 | 8 | Cartridge | 300 ml | 1,180.00 | 18 | 9,440.00 |
| 2 | L7063-400 | LOCTITE SF 7063 Parts Cleaner | 34029099 | 24 | Nos | 400 ml aerosol | 520.00 | 18 | 12,480.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 21,920.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 3,945.60 |
| **Grand total (`grand_total`)** | **25,865.60** |

**Payment terms:** Net 60 days from the date of invoice. Payment through the vendor portal.  
**Delivery instructions:** Gate entry at SIPCOT Building B.  
**Notes:** Vendor code HN-0457.

**What the app should show**

- Line 1: Below one shipper
- Line 2: Unit differs

**How to resolve it**

- Line 1: Round up to one shipper (12) or Keep as ordered.
- Line 2: Keep as ordered.

[Back to the order index](#order-index)

<a id="po-26"></a>
### 26 · DMF/PO/26/0148 · Deccan Metal Finishers

*New customer that assumed the 5% cleaner discount for 6 cans; the slab starts at 10.*  
PDF: [`2-with-errors/PO-26_Deccan_Metal_Finishers.pdf`](2-with-errors/PO-26_Deccan_Metal_Finishers.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | DMF/PO/26/0148 |
| PO date (`po_date`) | 25 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 04 Nov 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Deccan Metal Finishers**<br>Shed 22, IDA Cherlapally<br>Hyderabad, Telangana 500051<br>GSTIN 36AAHFD2245L1Z0 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Deccan Metal Finishers**<br>Shed 22, IDA Cherlapally<br>Hyderabad, Telangana 500051 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Cherlapally Plant**<br>Shed 22, IDA Cherlapally<br>Hyderabad, Telangana 500051 |
| Contact email (sender for Gmail demos) | orders@deccanmetal.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | BC750-20 | BONDERITE C-NE 750 Alkaline Cleaner | 34029099 | 6 | Can | 20 kg | 4,180.00 | 18 | 25,080.00 |
| 2 | L7063-400 | LOCTITE SF 7063 Parts Cleaner | 34029099 | 12 | Can | 400 ml aerosol | 520.00 | 18 | 6,240.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 31,320.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 5,637.60 |
| **Grand total (`grand_total`)** | **36,957.60** |

**Payment terms:** 50% advance with the order confirmation, balance within 15 days of delivery.  
**Delivery instructions:** Deliver to Shed 22, IDA Cherlapally. Unloading by hand.  
**Notes:** First order for the plating line pre-treatment.

**What the app should show**

- Request: New customer
- Line 1: Price mismatch

**How to resolve it**

- Customer: Create customer from PO.
- Line 1: Use our price (4,400).

[Back to the order index](#order-index)

<a id="po-27"></a>
### 27 · HPS/PO/2026/0418 · Horizon Packaging Solutions LLP

*The customer re-sent PO HPS/PO/2026/0418 with one new line and no price for it.*  
PDF: [`2-with-errors/PO-27_Horizon_Packaging_Solutions_LLP.pdf`](2-with-errors/PO-27_Horizon_Packaging_Solutions_LLP.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | HPS/PO/2026/0418 |
| PO date (`po_date`) | 26 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 05 Nov 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Horizon Packaging Solutions LLP**<br>702, Shapath Hexa, S. G. Highway<br>Ahmedabad, Gujarat 380054<br>GSTIN 24AAJFH5530R1Z6 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Horizon Packaging Solutions LLP**<br>702, Shapath Hexa, S. G. Highway<br>Ahmedabad, Gujarat 380054 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Sanand Unit**<br>Shed 14, GIDC Estate<br>Sanand, Gujarat 382110 |
| Contact email (sender for Gmail demos) | buying@horizonpack.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | T9120-310 | TEROSON MS 9120 SF Sealant and Adhesive | 32141000 | 96 | Cartridge | 310 ml | 655.50 | 18 | 62,928.00 |
| 2 | L5900-300 | LOCTITE SI 5900 Flange Sealant | 32141000 | 24 | Cartridge | 300 ml | 1,180.00 | 18 | 28,320.00 |
| 3 | L638-50 | LOCTITE 638 Retaining Compound | 35069190 | 10 | Bottle | 50 ml | — | 18 | — |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 91,248.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 16,424.64 |
| **Grand total (`grand_total`)** | **1,07,672.64** |

**Payment terms:** Net 45 days from receipt of goods. Payment by RTGS against original invoice and delivery challan.  
**Delivery instructions:** Deliver to Shed 14, GIDC Sanand.  
**Notes:** Revised PO: retaining compound added.

**What the app should show**

- Line 3: No price on PO
- On Accept: Duplicate PO number (same number as order [04](#po-04))

**How to resolve it**

- Line 3: Use our price (950).
- Accept after order 4: the app warns that this PO number already exists for the customer.

[Back to the order index](#order-index)

<a id="po-28"></a>
### 28 · SHA/PUR/26/2371 · Shakti Home Appliances Pvt. Ltd.

*Three separate problems on one order.*  
PDF: [`2-with-errors/PO-28_Shakti_Home_Appliances.pdf`](2-with-errors/PO-28_Shakti_Home_Appliances.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | SHA/PUR/26/2371 |
| PO date (`po_date`) | 27 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 06 Nov 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Shakti Home Appliances Pvt. Ltd.**<br>C-56, Sector 63<br>Noida, Uttar Pradesh 201301<br>GSTIN 09AACCS8812D1Z4 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Shakti Home Appliances Pvt. Ltd.**<br>C-56, Sector 63<br>Noida, Uttar Pradesh 201301 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Noida Factory**<br>Plot C-56, Sector 63<br>Noida, Uttar Pradesh 201301 |
| Contact email (sender for Gmail demos) | purchase@shaktihome.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | L2400-50 | LOCTITE 2400 Threadlocker, Medium Strength | 35069190 | 20 | Bottle | 50 ml | 880.00 | 18 | 17,600.00 |
| 2 | T9120-310 | TEROSON MS 9120 SF Sealant and Adhesive | 32141000 | 50 | Cartridge | 310 ml | 655.50 | 18 | 32,775.00 |
| 3 | L243-50 | LOCTITE 243 Threadlocker, Medium Strength | 35069190 | 30 | Pcs | 50 ml | 850.00 | 18 | 25,500.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 75,875.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 13,657.50 |
| **Grand total (`grand_total`)** | **89,532.50** |

**Payment terms:** Net 30 days from the date of invoice. Payment by NEFT/RTGS; quote the PO number on the invoice.  
**Delivery instructions:** Deliver to the Noida Factory stores.  
**Notes:** Line items as per indent IND-26-0912.

**What the app should show**

- Line 1: Not supplied
- Line 2: Not full shippers
- Line 3: Unit differs

**How to resolve it**

- Line 1: Map product to LOCTITE 243 (L243-50).
- Line 2: Apply rounded quantity (48).
- Line 3: Keep as ordered.

[Back to the order index](#order-index)

<a id="po-29"></a>
### 29 · IMW/PUR/26-27/0057 · Indus Metalworks Pvt. Ltd.

*New customer that describes one product instead of giving its code.*  
PDF: [`2-with-errors/PO-29_Indus_Metalworks.pdf`](2-with-errors/PO-29_Indus_Metalworks.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | IMW/PUR/26-27/0057 |
| PO date (`po_date`) | 28 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 09 Nov 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Indus Metalworks Pvt. Ltd.**<br>B-17, Focal Point Phase 8<br>Ludhiana, Punjab 141010<br>GSTIN 03AAICI9918N1Z5 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Indus Metalworks Pvt. Ltd.**<br>B-17, Focal Point Phase 8<br>Ludhiana, Punjab 141010 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Focal Point Works**<br>B-17, Focal Point Phase 8<br>Ludhiana, Punjab 141010 |
| Contact email (sender for Gmail demos) | purchase@indusmetalworks.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | — | Retaining compound, high strength, 50 ml | 35069190 | 20 | Bottle | 50 ml | 950.00 | 18 | 19,000.00 |
| 2 | L270-50 | LOCTITE 270 Threadlocker, High Strength | 35069190 | 20 | Bottle | 50 ml | 900.00 | 18 | 18,000.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 37,000.00 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 6,660.00 |
| **Grand total (`grand_total`)** | **43,660.00** |

**Payment terms:** Net 30 days from the date of invoice. Payment by NEFT/RTGS; quote the PO number on the invoice.  
**Delivery instructions:** Deliver to B-17, Focal Point Phase 8, Ludhiana.  
**Notes:** First order. Delivery by road transport.

**What the app should show**

- Request: New customer
- Line 1: Missing product code

**How to resolve it**

- Customer: Create customer from PO.
- Line 1: Map product to LOCTITE 638 (L638-50).

[Back to the order index](#order-index)

<a id="po-30"></a>
### 30 · VAC/PO/26-27/0471 · Vardhan Auto Components Pvt. Ltd.

*A hurried order: wrong slab price, an odd quantity, a missing price and a small quantity.*  
PDF: [`2-with-errors/PO-30_Vardhan_Auto_Components.pdf`](2-with-errors/PO-30_Vardhan_Auto_Components.pdf)

| Field | Value |
|---|---|
| PO number (`po_number`) | VAC/PO/26-27/0471 |
| PO date (`po_date`) | 29 Oct 2026 |
| Requested delivery (`requested_delivery_date`) | 09 Nov 2026 |
| Currency (`currency`) | INR |
| Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`) | **Vardhan Auto Components Pvt. Ltd.**<br>Plot 18, Bhosari Industrial Estate<br>Pune, Maharashtra 411026<br>GSTIN 27AAACV4821K1Z3 |
| Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`) | **Henkel Adhesives Technologies India Pvt. Ltd.**<br>Henkel House, Off Western Express Highway<br>Goregaon East, Mumbai, Maharashtra 400063<br>GSTIN 27AAACH1234B1ZB |
| Bill to (`bill_to_name`, `bill_to_address`) | **Vardhan Auto Components Pvt. Ltd.**<br>Plot 18, Bhosari Industrial Estate<br>Pune, Maharashtra 411026 |
| Ship to (`ship_to_name`, `ship_to_address`) | **Chakan Plant 2**<br>Plant 2 Receiving Bay<br>Plot 42, Auto Components Park<br>Chakan, Pune, Maharashtra 410501 |
| Contact email (sender for Gmail demos) | purchase@vardhanauto.in |

| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | Amount (₹) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | L243-50 | LOCTITE 243 Threadlocker, Medium Strength | 35069190 | 45 | Bottle | 50 ml | 824.50 | 18 | 37,102.50 |
| 2 | L5900-300 | LOCTITE SI 5900 Flange Sealant | 32141000 | 12 | Cartridge | 300 ml | — | 18 | — |
| 3 | L401-20 | LOCTITE 401 Instant Adhesive | 35069190 | 10 | Tube | 20 g | 420.00 | 18 | 4,200.00 |
| 4 | BC750-20 | BONDERITE C-NE 750 Alkaline Cleaner | 34029099 | 3 | Can | 20 kg | 4,400.00 | 18 | 13,200.00 |

| Totals | ₹ |
|---|---|
| Subtotal (`subtotal`) | 54,502.50 |
| Discount (`discount_amount`) | 0.00 |
| Tax rate (`tax_rate`) | 18% |
| Tax (`tax_amount`) | 9,810.45 |
| **Grand total (`grand_total`)** | **64,312.95** |

**Payment terms:** Net 45 days from receipt of goods. Payment by RTGS against original invoice and delivery challan.  
**Delivery instructions:** Deliver to Plant 2 Receiving Bay between 09:00 and 16:00, Monday to Saturday.  
**Notes:** Emergency order raised by the night shift.

**What the app should show**

- Line 1: Price mismatch, Not full shippers
- Line 2: No price on PO
- Line 3: Below one shipper

**How to resolve it**

- Line 1: Use our price (850), then Apply rounded quantity (40) or Keep as ordered.
- Line 2: Use our price (1,180).
- Line 3: Round up to one shipper (20) or Remove line.

[Back to the order index](#order-index)

