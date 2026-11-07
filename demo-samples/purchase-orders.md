# Purchase order review guide
Reference date: 2026-11-07

GST numbers and business records in this sample set are illustrative and are not verified registrations.

## Customer reference data
| Customer | GSTIN | Default delivery address |
|---|---|---|
| Deccan Fastening Solutions Pvt Ltd | 29ABCDE1234F1ZW | No. 14, 3rd Phase, Peenya Industrial Area, Bengaluru, Karnataka 560058 |
| Konkan Auto Components Ltd | 27ABCDE2345G1ZS | Plot B-9, Chakan MIDC Phase I, Pune district, Maharashtra 410501 |
| Sahyadri Flexible Packaging Pvt Ltd | 27ABCDE3456H1ZK | F-17, MIDC Ambad, Nashik, Maharashtra 422010 |
| Coromandel Modern Trade LLP | 33ABCDE4567J1ZG | Plot 88, SIPCOT Industrial Park, Sriperumbudur, Kancheepuram district, Tamil Nadu 602105 |
| Thar Steel Fabricators Pvt Ltd | 08ABCDE5678K1Z1 | Road No. 9, Vishwakarma Industrial Area, Jaipur, Rajasthan 302013 |
## PO 01 - Single delivery required
Ready to accept.
Expected planning result: Single shipment. The customer requires both lines in the same delivery.

- 2026-11-16: line 1: 20 Bottle, line 2: 20 Bottle
## PO 02 - Two deliveries with exact quantities
Ready to accept.
Expected planning result: Two shipments. The customer booked two receiving slots and supplied both allocations.

- 2026-11-16: line 1: 40 Tube, line 2: 20 Bottle
- 2026-11-18: line 1: 60 Tube, line 2: 20 Bottle
## PO 03 - Partial deliveries allowed
Line 2 is printed at 12% GST, but the product is taxed at 18%. Use our tax rate on line 2.
Expected planning result: One suggested shipment. Partial delivery is optional. Use the requested deadline as the draft date and verify availability before confirming.

- 2026-11-18: line 1: 500 Bottle, line 2: 20 Bottle
## PO 04 - Receiving limit determines split
Ready to accept.
Expected planning result: Two shipments. The receiving limit is 36 cartridges per delivery. Each carton contains 12 cartridges.

- 2026-11-16: line 1: 24 Cartridge, line 2: 12 Cartridge
- 2026-11-18: line 2: 24 Cartridge
## PO 05 - Bulk adhesive delivered in three batches
Ready to accept.
Expected planning result: Three shipments. The buyer specified three receiving dates for the bulk adhesive. Each allocation is a multiple of 25 kg.

- 2026-11-16: line 1: 10 Bottle, line 2: 200 KG
- 2026-11-17: line 2: 150 KG
- 2026-11-18: line 2: 150 KG
## PO 06 - 1 missing field · product code
Map line 1 to LOCTITE 243 (1335884). Then plan one delivery for both lines.
Expected planning result: Single shipment. The customer requires both lines in the same delivery.

- 2026-11-16: line 1: 20 Bottle, line 2: 20 Bottle
## PO 07 - Delivery schedule needs clarification
Clarify the quantities and second delivery date with the buyer.
Expected planning result: Ask for clarification. The first date and final deadline are available. The quantities for each delivery and the second delivery date still need confirmation.

## PO 08 - 3 missing fields · header and unit
Enter PO-20261107-008, restore the supplier name shown on the clean POs, and set line 1 to Bottle.
Expected planning result: One suggested shipment. Partial delivery is optional. Use the requested deadline as the draft date and verify availability before confirming.

- 2026-11-18: line 1: 500 Bottle, line 2: 20 Bottle
## PO 09 - 3 missing fields - header and product code
Restore the PO number and supplier name, and map line 1 to TEROSON BOND 180 (2789092).
Expected planning result: Two shipments. The receiving limit is 36 cartridges per delivery. Each carton contains 12 cartridges.

- 2026-11-16: line 1: 24 Cartridge, line 2: 12 Cartridge
- 2026-11-18: line 2: 24 Cartridge
## PO 10 - 2 missing fields · price and unit
Apply the catalog price of ₹2,550 per bottle on line 1 and set line 2 to KG. Affected totals are blank until the price is supplied.
Expected planning result: Two shipments after PO review. The customer requested each line in full on a separate date.

- 2026-11-16: line 1: 10 Bottle
- 2026-11-18: line 2: 500 KG
## PO 11 - Price mismatch and conflicting split
Apply the catalog price of ₹420 per bottle. The order quantity remains 40 bottles.
Expected planning result: Ask for clarification. Cartons contain 20 bottles. Ask whether 20 + 20 is acceptable before applying a plan. The requested 15 + 25 conflicts with the full-carton rule.

## PO 12 - Ordered quantity exceeds full packs
Review 56 bottles against cartons of 10. For this demo, assume the buyer agrees to round down to 50 before accepting the PO.
Expected planning result: Two shipments after quantity resolution. Plan against the accepted quantity of 50. Allocate the requested first drop of 30 and the remaining 20.

- 2026-11-16: line 1: 30 Bottle
- 2026-11-18: line 1: 20 Bottle
## PO 13 - CS and EA conversion before split
Confirm 2 CS = 20 bottles at ₹700 each and 20 EA = 20 tubes at ₹1,200 each. Keep the PO line amounts.
Expected planning result: Two shipments after conversion. Allocate in the accepted standard units. One case of line 1 contains 10 bottles.

- 2026-11-16: line 1: 10 Bottle, line 2: 20 Tube
- 2026-11-18: line 1: 10 Bottle
## PO 14 - BAG conversion before split
Confirm 2 BAG = 50 kg at ₹500 per kg. The line amount remains ₹25,000.
Expected planning result: Two shipments after conversion. One bag contains 25 kg. Allocate 25 kg per delivery.

- 2026-11-16: line 1: 25 KG
- 2026-11-18: line 1: 25 KG
## PO 15 - New ship-to address
Match Konkan and add the Ranjangaon ship-to address. The starting customer fixture includes only the Chakan address.
Expected planning result: Single shipment after address resolution. The buyer requires one delivery to the Ranjangaon plant.

- 2026-11-17: line 1: 100 Tube, line 2: 40 Bottle