# Henkel demo purchase orders

The download contains five clean orders and ten review scenarios. The prices, buyer names, and tax rate are demonstration data.

## Starting customer data

Reset Demo Data restores the Henkel catalog and clears customers. In Customers, add the five buyers and their default addresses below before uploading the PDFs. Use the address text as printed. Konkan's Ranjangaon address is added when reviewing PO 15.

| Customer | Default delivery location | Address |
|---|---|---|
| Deccan Fastening Solutions Pvt Ltd | Deccan Fastening - Peenya Warehouse | No. 14, 3rd Phase, Peenya Industrial Area<br>Bengaluru, Karnataka 560058 |
| Konkan Auto Components Ltd | Konkan Auto Components - Chakan Plant | Plot B-9, Chakan MIDC Phase I<br>Pune district, Maharashtra 410501 |
| Sahyadri Flexible Packaging Pvt Ltd | Sahyadri Flexible Packaging - Ambad Unit | F-17, MIDC Ambad<br>Nashik, Maharashtra 422010 |
| Coromandel Modern Trade LLP | Coromandel Modern Trade - Sriperumbudur DC | Plot 88, SIPCOT Industrial Park<br>Sriperumbudur, Kancheepuram district, Tamil Nadu 602105 |
| Thar Steel Fabricators Pvt Ltd | Thar Steel Fabricators - VKI Works | Road No. 9, Vishwakarma Industrial Area<br>Jaipur, Rajasthan 302013 |

## Order scenarios

### [01](1-correct/PO-01_Deccan_Fastening_Solutions_Pvt_Ltd.pdf) · Single delivery required

Ready to accept with the starting customer data.

**Expected planning result** · Single shipment. The customer requires both lines in the same delivery.
- 16 Nov 2026 (09:00–12:00) · line 1, 20 Bottle and line 2, 20 Bottle

### [02](1-correct/PO-02_Konkan_Auto_Components_Ltd.pdf) · Two deliveries with exact quantities

Ready to accept with the starting customer data.

**Expected planning result** · Two shipments. The customer booked two receiving slots and supplied both allocations.
- 16 Nov 2026 · line 1, 40 Tube and line 2, 20 Bottle
- 20 Nov 2026 · line 1, 60 Tube and line 2, 20 Bottle

### [03](1-correct/PO-03_Coromandel_Modern_Trade_LLP.pdf) · Partial deliveries allowed

Ready to accept with the starting customer data.

**Expected planning result** · One suggested shipment. Partial delivery is optional. Use the requested deadline as the draft date and verify availability before confirming.
- 20 Nov 2026 (08:00–16:00) · line 1, 500 Bottle and line 2, 20 Bottle

### [04](1-correct/PO-04_Sahyadri_Flexible_Packaging_Pvt_Ltd.pdf) · Receiving limit determines split

Ready to accept with the starting customer data.

**Expected planning result** · Two shipments. The receiving limit is 36 cartridges per delivery. Each carton contains 12 cartridges.
- 16 Nov 2026 · line 1, 24 Cartridge and line 2, 12 Cartridge
- 20 Nov 2026 · line 2, 24 Cartridge

### [05](1-correct/PO-05_Thar_Steel_Fabricators_Pvt_Ltd.pdf) · Bulk adhesive delivered in three batches

Ready to accept with the starting customer data.

**Expected planning result** · Three shipments. The buyer specified three receiving dates for the bulk adhesive. Each allocation is a multiple of 25 kg.
- 16 Nov 2026 · line 1, 10 Bottle and line 2, 200 KG
- 18 Nov 2026 · line 2, 150 KG
- 20 Nov 2026 · line 2, 150 KG

### [06](2-with-errors/PO-06_Deccan_Fastening_Solutions_Pvt_Ltd.pdf) · 1 missing field · product code

Map line 1 to LOCTITE 243 (1335884). Then plan one delivery for both lines.

**Expected planning result** · Single shipment. The customer requires both lines in the same delivery.
- 16 Nov 2026 (09:00–12:00) · line 1, 20 Bottle and line 2, 20 Bottle

### [07](2-with-errors/PO-07_Konkan_Auto_Components_Ltd.pdf) · 1 missing field · PO date

Enter the PO date of 9 Nov 2026. Then clarify the delivery schedule.

**Expected planning result** · Ask for clarification. The first date and final deadline are available. The quantities for each delivery and the second delivery date still need confirmation.

### [08](2-with-errors/PO-08_Coromandel_Modern_Trade_LLP.pdf) · 3 missing fields · header and unit

Enter DEMO-008, restore the supplier name shown on the clean POs, and set line 1 to Bottle.

**Expected planning result** · One suggested shipment. Partial delivery is optional. Use the requested deadline as the draft date and verify availability before confirming.
- 20 Nov 2026 (08:00–16:00) · line 1, 500 Bottle and line 2, 20 Bottle

### [09](2-with-errors/PO-09_Sahyadri_Flexible_Packaging_Pvt_Ltd.pdf) · 4 missing fields · header and product code

Enter DEMO-009 and 9 Nov 2026, restore the supplier name shown on the clean POs, and map line 1 to TEROSON BOND 180 (2789092).

**Expected planning result** · Two shipments. The receiving limit is 36 cartridges per delivery. Each carton contains 12 cartridges.
- 16 Nov 2026 · line 1, 24 Cartridge and line 2, 12 Cartridge
- 20 Nov 2026 · line 2, 24 Cartridge

### [10](2-with-errors/PO-10_Thar_Steel_Fabricators_Pvt_Ltd.pdf) · 2 missing fields · price and unit

Apply the catalog price of ₹2,550 per bottle on line 1 and set line 2 to KG. Affected totals are blank until the price is supplied.

**Expected planning result** · Two shipments after PO review. The customer requested each line in full on a separate date.
- 16 Nov 2026 · line 1, 10 Bottle
- 20 Nov 2026 · line 2, 500 KG

### [11](2-with-errors/PO-11_Konkan_Auto_Components_Ltd.pdf) · Price mismatch and conflicting split

Apply the catalog price of ₹420 per bottle. The order quantity remains 40 bottles.

**Expected planning result** · Ask for clarification. Cartons contain 20 bottles. Ask whether 20 + 20 is acceptable before applying a plan. The requested 15 + 25 conflicts with the full-carton rule.

### [12](2-with-errors/PO-12_Deccan_Fastening_Solutions_Pvt_Ltd.pdf) · Ordered quantity exceeds full packs

Review 56 bottles against cartons of 10. For this demo, assume the buyer agrees to round down to 50 before accepting the PO.

**Expected planning result** · Two shipments after quantity resolution. Plan against the accepted quantity of 50. Allocate the requested first drop of 30 and the remaining 20.
- 16 Nov 2026 · line 1, 30 Bottle
- 20 Nov 2026 · line 1, 20 Bottle

### [13](2-with-errors/PO-13_Konkan_Auto_Components_Ltd.pdf) · CS and EA conversion before split

Confirm 2 CS = 20 bottles at ₹700 each and 20 EA = 20 tubes at ₹1,200 each. Keep the PO line amounts.

**Expected planning result** · Two shipments after conversion. Allocate in the accepted standard units. One case of line 1 contains 10 bottles.
- 16 Nov 2026 · line 1, 10 Bottle and line 2, 20 Tube
- 20 Nov 2026 · line 1, 10 Bottle

### [14](2-with-errors/PO-14_Sahyadri_Flexible_Packaging_Pvt_Ltd.pdf) · BAG conversion before split

Confirm 2 BAG = 50 kg at ₹500 per kg. The line amount remains ₹25,000.

**Expected planning result** · Two shipments after conversion. One bag contains 25 kg. Allocate 25 kg per delivery.
- 16 Nov 2026 · line 1, 25 KG
- 20 Nov 2026 · line 1, 25 KG

### [15](2-with-errors/PO-15_Konkan_Auto_Components_Ltd.pdf) · New ship-to address

Match Konkan and add the Ranjangaon ship-to address. The starting customer fixture includes only the Chakan address.

**Expected planning result** · Single shipment after address resolution. The buyer requires one delivery to the Ranjangaon plant.
- 18 Nov 2026 (10:00–14:00) · line 1, 100 Tube and line 2, 40 Bottle
