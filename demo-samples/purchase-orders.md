# Purchase order review guide
Reference date: 2026-11-08

GST numbers and business records in this sample set are illustrative and are not verified registrations.
Reset Demo Data removes all customers, so the first PO from each customer asks to create it.
Process PO 02 before PO 05: PO 05 is the same customer ordering for a new address.

## Customer reference data
| Customer | GSTIN | Default delivery address |
|---|---|---|
| Deccan Fastening Solutions Pvt Ltd | 29ABCDE1234F1ZW | No. 14, 3rd Phase, Peenya Industrial Area, Bengaluru, Karnataka 560058 |
| Konkan Auto Components Ltd | 27ABCDE2345G1ZS | Plot B-9, Chakan MIDC Phase I, Pune district, Maharashtra 410501 |
| Coromandel Modern Trade LLP | 33ABCDE4567J1ZG | Plot 88, SIPCOT Industrial Park, Sriperumbudur, Kancheepuram district, Tamil Nadu 602105 |

## PO 01 - Clean order, single shipment
Every line matches the product master, including the 2% quantity discount on line 4. Create the customer, then accept the PO as sent.

Expected planning result: Single shipment. The customer requires all lines in the same delivery.

- 2026-11-17: line 1: 40 Bottle, line 2: 20 Bottle, line 3: 30 Bottle, line 4: 100 Bottle, line 5: 40 Tube

## PO 02 - Price and tax checks, two shipments
Line 2 is priced below our list price: keep the customer's promotional price. Line 3 misses the 2% discount for 120 bottles: use our price of ₹2,156. Line 4 is printed at 12% GST and line 5 has no GST: use our 18% on both. Create the customer.

- Line 2: PRICE_MISMATCH -> Keep customer price
- Line 3: PRICE_MISMATCH -> Use our price
- Line 4: TAX_MISMATCH -> Use our tax rate
- Line 5: MISSING_PO_TAX -> Use our tax rate

Expected planning result: Two shipments. The customer booked two receiving slots and gave the quantities for each.

- 2026-11-17: line 1: 30 Bottle, line 2: 20 Bottle, line 4: 24 Cartridge
- 2026-11-24: line 1: 30 Bottle, line 3: 120 Bottle, line 4: 24 Cartridge, line 5: 24 Cartridge

## PO 03 - Units and quantities, two shipments
Every line fails. Confirm 5 CS as 50 bottles at ₹700 and 200 Nos as 200 bottles. Round line 3 down from 56 to 50 bottles (cartons of 10) and line 4 up from 10 to one carton of 20 tubes. Box is not a unit we know for line 5: add the rule Box = 12 Cartridge, then confirm 36 cartridges at ₹400. Line 6 has no unit: enter Cartridge. Work top to bottom: entering a unit saves the lines, after which a conversion also asks you to confirm the price basis. Create the customer.

- Line 1: UNIT_MISMATCH -> Confirm conversion
- Line 2: UNIT_MISMATCH -> Confirm conversion
- Line 3: NOT_FULL_SHIPPERS -> Apply rounded qty
- Line 4: BELOW_ONE_SHIPPER -> Round up to one shipper
- Line 5: add the unit rule Box = 12
- Line 5: UNIT_MISMATCH -> Confirm conversion
- Line 6: enter uom Cartridge

Expected planning result: Two shipments. Two deliveries in full cartons, about half of each line in each, planned in our units after conversion and rounding.

- 2026-11-18: line 1: 30 Bottle, line 2: 100 Bottle, line 3: 30 Bottle, line 4: 20 Tube, line 5: 24 Cartridge, line 6: 24 Cartridge
- 2026-11-25: line 1: 20 Bottle, line 2: 100 Bottle, line 3: 20 Bottle, line 5: 12 Cartridge, line 6: 12 Cartridge

## PO 04 - Returning customer, new address, three shipments
Konkan links automatically by GSTIN once PO 02 has created it; add the new Ranjangaon address. Confirm 20 BAG as 500 kg at ₹490 (2% for 500 kg) and 30 Pcs as 30 bottles. Line 4 already has the 4% discount for 500 bottles.

- Line 1: UNIT_MISMATCH -> Confirm conversion
- Line 5: UNIT_MISMATCH -> Confirm conversion

Expected planning result: Three shipments. The buyer gave the quantities for three receiving dates at the new Ranjangaon plant.

- 2026-11-16: line 1: 200 KG, line 2: 24 Cartridge, line 3: 12 Cartridge, line 4: 200 Bottle, line 5: 10 Bottle
- 2026-11-23: line 1: 150 KG, line 2: 24 Cartridge, line 3: 12 Cartridge, line 4: 160 Bottle, line 5: 10 Bottle
- 2026-11-30: line 1: 150 KG, line 2: 24 Cartridge, line 3: 12 Cartridge, line 4: 140 Bottle, line 5: 10 Bottle

## PO 05 - Manual customer and address linking, products and missing data, single shipment
The GSTIN is mistyped (the last letter should be S), so link the PO to Konkan, then link the address to Ranjangaon, one of Konkan's two addresses. Enter the missing PO number. Map line 1 (no code) to LOCTITE 243 (1335884) and line 2 (the customer's code LT-5772) to LOCTITE 577 (848742). Remove line 3, which we do not supply. Line 4 has no price: use our price of ₹850. Keep 15 bottles on line 5 as ordered.

- Line 1: MISSING_CODE -> Map product 1335884
- Line 2: NOT_SUPPLIED -> Map product 848742
- Line 3: NOT_SUPPLIED -> Remove line
- Line 4: MISSING_PO_PRICE -> Use our price
- Line 5: NOT_FULL_SHIPPERS -> Keep as ordered

Expected planning result: Single shipment. The customer wants the complete order together. A line kept as ordered may ship in part cartons.

- 2026-11-19: line 1: 30 Bottle, line 2: 20 Bottle, line 4: 40 Bottle, line 5: 15 Bottle
