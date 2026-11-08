# Demo purchase orders: final set

Five PDFs and one re-upload cover every review, customer, email and delivery-planning feature. Every price, discount, carton size and GST rate below is checked against the demo catalog that Reset Demo Data restores.

Dates show the template (PO date 9 Nov 2026). The download moves every date to the day it is generated, so the delivery dates in the PDFs follow that day.

## Verdict on the current five PDFs

The current set covers most features. These gaps are closed in the final set:

- **Manual customer linking (Link to existing customer):** not shown. Added in PO-05: a returning customer whose GSTIN is mistyped.
- **Manual address linking (Link to existing address):** not shown. Added in PO-05: the delivery address is written differently from the saved one.
- **Choosing between multiple addresses:** not shown. After PO-04, Konkan has two addresses (Chakan and Ranjangaon), and PO-05 links to one of them.
- **Automatic address linking:** not shown. The re-upload of PO-01 links Deccan and its Peenya address with no review.
- **4% quantity discount:** not shown. Added in PO-04: 500 bottles of LOCTITE 401 at ₹403.20.
- **BAG conversion:** not shown. Added in PO-04: 20 BAG of TECHNOMELT becomes 500 kg.
- **A unit that is not in our list:** not shown. Added in PO-03 line 5: 3 Box of TEROSON BOND 180, where you add the rule Box = 12 cartridges during review.
- **Keep as ordered:** not shown. Added in PO-05: the customer needs exactly 15 bottles, not full cartons.
- **Duplicate PO and rejection:** not shown. The re-upload of PO-01 is flagged as a duplicate and rejected, which sends the rejection email.

What changes from the current five:

- PO-01 and PO-02 stay as they are.
- PO-03 gains a sixth line, the unit that is not in our list.
- PO-04 is now Konkan's second order (it was PO-05), with BAG and the 4% discount added.
- PO-05 is new: Konkan with a mistyped GSTIN. It takes over the product and missing-data lines from the Sahyadri PO, which is dropped.

## Demo order

Run Reset Demo Data first; it removes all customers. Then process the files in this order:

1. **PO-01 Deccan:** create the customer and accept as sent. Single shipment.
2. **PO-02 Konkan:** create the customer, then resolve the price and tax checks. Two shipments.
3. **PO-03 Coromandel:** create the customer, then resolve the unit and quantity checks. Two shipments.
4. **PO-04 Konkan:** linked automatically by GSTIN; add the new Ranjangaon address. Three shipments.
5. **PO-05 Konkan, GSTIN mistyped:** link to Konkan, link the Ranjangaon address, then resolve the product and missing-data checks. Single shipment.
6. **Re-upload PO-01:** links automatically to Deccan and Peenya, is flagged as a duplicate when you accept it, and you reject it.

## Feature coverage

**Line check results**

- All lines pass: PO-01
- Some lines fail: PO-02 (4 of 5) and PO-04 (2 of 5)
- All lines fail: PO-03 (6 of 6) and PO-05 (5 of 5)

**Price and discount**

- Price matches: PO-01
- Price below ours, kept as the customer's price: PO-02 line 2
- Customer missed our discount, so use our price: PO-02 line 3
- No price printed: PO-05 line 4
- 2% discount (100 to 499 units): PO-01 line 4, PO-02 line 3, PO-03 line 2
- 4% discount (500 units and more): PO-04 line 4
- 2% discount on kilograms (500 kg and more): PO-04 line 1

**Quantity and cartons**

- Full cartons: most lines
- Not full cartons, rounded down: PO-03 line 3
- Less than one carton, rounded up to one: PO-03 line 4
- Not full cartons, kept as ordered: PO-05 line 5

**Units**

- Case (CS): PO-03 line 1
- Alias Nos: PO-03 line 2
- Alias Pcs: PO-04 line 5
- BAG: PO-04 line 1
- Unit not in our list (Box): PO-03 line 5
- No unit printed: PO-03 line 6

**GST**

- Rate matches: most lines
- Wrong rate (12%): PO-02 line 4
- No rate printed: PO-02 line 5

**Products**

- No product code: PO-05 line 1
- The customer's own code, mapped to ours: PO-05 line 2
- A product we don't supply, removed: PO-05 line 3

**PO header**

- Missing PO number: PO-05

**Customers and addresses**

- New customer, created: PO-01, PO-02, PO-03
- Returning customer, linked automatically by GSTIN: PO-04
- Mistyped GSTIN, linked manually: PO-05
- New address, added: PO-04
- Address written differently, linked manually to one of two addresses: PO-05
- Customer and address both linked automatically: the re-upload of PO-01

**Customer emails**

- Received: every PO
- Discrepancy: PO-02, PO-03, PO-04, PO-05
- Accepted, listing what changed: PO-01 to PO-05
- Rejected, with the reason: the re-upload of PO-01

**Delivery planning**

- Single shipment: PO-01 (with a receiving window), PO-05 (including a kept non-full quantity)
- Two shipments: PO-02 (quantities given by the customer), PO-03 (about half each, full cartons, after conversion and rounding)
- Three shipments: PO-04

**Duplicate PO**

- The re-upload of PO-01

---

## PO-01 · Deccan Fastening Solutions Pvt Ltd: all lines pass, single shipment

- **Customer:** Deccan Fastening Solutions Pvt Ltd, GSTIN 29ABCDE1234F1ZW
- **Ship to:** Deccan Fastening - Peenya Warehouse, No. 14, 3rd Phase, Peenya Industrial Area, Bengaluru, Karnataka 560058
- **Review:** create the customer (Peenya becomes the default address), then accept as sent.

Lines as printed (all at 18% GST):

1. 1335884 LOCTITE 243 medium-strength threadlocker 50 mL: 40 Bottle × ₹700.00 = ₹28,000.00
2. 1367281 LOCTITE 263 red high-strength threadlocker 50 mL: 20 Bottle × ₹850.00 = ₹17,000.00
3. 848742 LOCTITE 577 pipe thread sealant 50 mL: 30 Bottle × ₹710.00 = ₹21,300.00
4. 1669715 LOCTITE 401 general-purpose instant adhesive 20 g: 100 Bottle × ₹411.60 = ₹41,160.00. This is ₹420 less the 2% discount for 100 bottles.
5. 135462 LOCTITE 454 instant adhesive gel 20 g: 40 Tube × ₹1,200.00 = ₹48,000.00

- **Totals:** subtotal ₹155,460.00 · GST ₹27,982.80 · grand total ₹183,442.80
- **Delivery instructions:** "Deliver the complete order to the Peenya warehouse on 17 Nov 2026 between 09:00 and 12:00. All lines must arrive together. Partial deliveries are not accepted."
- **Plan:** one shipment on 17 Nov with every line in full, and the receiving window 09:00 to 12:00 added to its notes.

## PO-02 · Konkan Auto Components Ltd: price and tax checks, two shipments

- **Customer:** Konkan Auto Components Ltd, GSTIN 27ABCDE2345G1ZS
- **Ship to:** Konkan Auto Components - Chakan Plant, Plot B-9, Chakan MIDC Phase I, Pune district, Maharashtra 410501
- **Review:** create the customer (Chakan becomes the default address).

Lines as printed:

1. 1367281 LOCTITE 263 50 mL: 60 Bottle × ₹850.00 = ₹51,000.00 · 18%. **Passes.**
2. 1511183 LOCTITE 263 250 mL: 20 Bottle × ₹2,450.00 = ₹49,000.00 · 18%. **Price mismatch:** our price is ₹2,550. Choose **Keep customer price**, with the note "Promotional price agreed with the buyer".
3. 271857 LOCTITE 460 low-odour instant adhesive 20 g: 120 Bottle × ₹2,200.00 = ₹264,000.00 · 18%. **Price mismatch:** 120 bottles earn 2%, so our price is ₹2,156. Choose **Use our price**.
4. 2789092 TEROSON BOND 180 310 mL: 48 Cartridge × ₹400.00 = ₹19,200.00 · **12%**. **Tax mismatch:** choose **Use our tax rate** (18%).
5. 2969712 TEROSON MS 934 310 mL: 24 Cartridge × ₹1,250.00 = ₹30,000.00 · **GST blank**. **Missing GST:** choose **Use our tax rate** (18%).

- **Printed totals:** blank, because line 5 has no GST.
- **After review:** subtotal ₹407,920.00 · GST ₹73,425.60 · grand total ₹481,345.60
- **Delivery instructions:** "Two receiving slots are booked at the Chakan plant. On 17 Nov 2026 deliver 30 bottles of line 1, 20 bottles of line 2 and 24 cartridges of line 4. On 24 Nov 2026 deliver 30 bottles of line 1, 120 bottles of line 3, 24 cartridges of line 4 and 24 cartridges of line 5."
- **Plan:**
  - 17 Nov: line 1 30, line 2 20, line 4 24
  - 24 Nov: line 1 30, line 3 120, line 4 24, line 5 24

## PO-03 · Coromandel Modern Trade LLP: units and quantities, every line fails, two shipments

- **Customer:** Coromandel Modern Trade LLP, GSTIN 33ABCDE4567J1ZG
- **Ship to:** Coromandel Modern Trade - Sriperumbudur DC, Plot 88, SIPCOT Industrial Park, Sriperumbudur, Kancheepuram district, Tamil Nadu 602105
- **Review:** create the customer.

Lines as printed (all at 18% GST):

1. 1335884 LOCTITE 243 50 mL: **5 CS** × ₹7,000.00 = ₹35,000.00. **Unit mismatch:** choose **Confirm conversion**, giving 50 Bottle at ₹700.
2. 1669715 LOCTITE 401 20 g: **200 Nos** × ₹411.60 = ₹82,320.00. **Unit mismatch:** choose **Confirm conversion**, giving 200 Bottle. The 2% discount applies.
3. 848742 LOCTITE 577 50 mL: **56 Bottle** × ₹710.00 = ₹39,760.00. **Not full cartons** (cartons of 10): choose **Apply rounded quantity**, giving 50 Bottle.
4. 135462 LOCTITE 454 gel 20 g: **10 Tube** × ₹1,200.00 = ₹12,000.00. **Less than one carton** (cartons of 20): choose **Round up to one carton**, giving 20 Tube.
5. 2789092 TEROSON BOND 180 310 mL: **3 Box** × ₹4,800.00 = ₹14,400.00. **Unit not in our list:** add the rule **Box = 12 Cartridge** from the review screen, then choose **Confirm conversion**, giving 36 Cartridge at ₹400.
6. 2969712 TEROSON MS 934 310 mL: 36 **(no unit)** × ₹1,250.00 = ₹45,000.00. **Unit missing:** enter **Cartridge**.

Work from top to bottom. Entering the unit on line 6 saves all the lines and drops their printed amounts, so a conversion confirmed after it also asks you to confirm which unit the price applies to.

- **Printed totals:** subtotal ₹228,480.00 · GST ₹41,126.40 · grand total ₹269,606.40
- **After review:** subtotal ₹236,220.00 · GST ₹42,519.60 · grand total ₹278,739.60
- **Delivery instructions:** "Split the order into two deliveries in full cartons only: about half of each line on 18 Nov 2026 and the balance on 25 Nov 2026."
- **Plan** (in our units, after conversion and rounding):
  - 18 Nov: line 1 30, line 2 100, line 3 30, line 4 20, line 5 24, line 6 24
  - 25 Nov: line 1 20, line 2 100, line 3 20, line 5 12, line 6 12

## PO-04 · Konkan Auto Components Ltd (second order): returning customer, new address, three shipments

- **Customer:** Konkan Auto Components Ltd, GSTIN 27ABCDE2345G1ZS, the same as PO-02.
- **Ship to:** Konkan Auto Components - Ranjangaon Plant, Plot D-4, Ranjangaon MIDC, Shirur, Pune district, Maharashtra 412220
- **Review:** the customer is **linked automatically by GSTIN**. The address is new, so choose **Add address**. Konkan now has two addresses.

Lines as printed (all at 18% GST):

1. 446180 TECHNOMELT SUPRA 100 hot-melt adhesive: **20 BAG** × ₹12,250.00 = ₹245,000.00. **Unit mismatch:** choose **Confirm conversion**, giving 500 KG at ₹490. That is the 2% discount for 500 kg.
2. 2789092 TEROSON BOND 180: 72 Cartridge × ₹400.00 = ₹28,800.00. **Passes.**
3. 2969712 TEROSON MS 934: 36 Cartridge × ₹1,250.00 = ₹45,000.00. **Passes.**
4. 1669715 LOCTITE 401: 500 Bottle × ₹403.20 = ₹201,600.00. **Passes:** ₹420 less the **4%** discount for 500 bottles.
5. 1335884 LOCTITE 243: **30 Pcs** × ₹700.00 = ₹21,000.00. **Unit mismatch:** choose **Confirm conversion**, giving 30 Bottle.

- **Totals:** subtotal ₹541,400.00 · GST ₹97,452.00 · grand total ₹638,852.00. Conversion keeps the amounts.
- **Delivery instructions:** "Arrange three deliveries to the Ranjangaon plant. On 16 Nov 2026 deliver 200 kg of line 1, 24 cartridges of line 2, 12 cartridges of line 3, 200 bottles of line 4 and 10 bottles of line 5. On 23 Nov 2026 deliver 150 kg of line 1, 24 cartridges of line 2, 12 cartridges of line 3, 160 bottles of line 4 and 10 bottles of line 5. On 30 Nov 2026 deliver 150 kg of line 1, 24 cartridges of line 2, 12 cartridges of line 3, 140 bottles of line 4 and 10 bottles of line 5."
- **Plan:**
  - 16 Nov: 200 kg, 24, 12, 200, 10
  - 23 Nov: 150 kg, 24, 12, 160, 10
  - 30 Nov: 150 kg, 24, 12, 140, 10

## PO-05 · Konkan Auto Components Ltd (third order): manual linking, products and missing data, single shipment

- **Customer as printed:** Konkan Auto Components Ltd, GSTIN **27ABCDE2345G1ZX**. This is mistyped: the last letter should be S.
- **Ship to as printed:** Konkan Auto Components, Ranjangaon Plant, Plot No. D4, MIDC Ranjangaon, Shirur Taluka, Pune 412220. The same plant, written differently.
- **PO number:** missing.
- **Review:**
  - The GSTIN matches no customer, so the PO asks for a customer. Choose **Link to existing customer** and pick Konkan.
  - The address doesn't match exactly, so choose **Link to existing address** and pick **Ranjangaon** from Konkan's two addresses.
  - Enter the PO number.

Lines as printed (all at 18% GST):

1. *(no code)* Loctite 243 threadlocker 50 ml: 30 Bottle × ₹700.00 = ₹21,000.00. **Product code missing:** choose **Map product** to 1335884.
2. LT-5772 Loctite 577 thread sealant 50 ml: 20 Bottle × ₹710.00 = ₹14,200.00. **Not our code:** choose **Map product** to 848742.
3. HY-UB100 Hylomar Universal Blue gasket compound 100 g: 10 Tube × ₹650.00 = ₹6,500.00. **Not supplied:** choose **Remove line**, with the note "Not a Henkel product".
4. 1367281 LOCTITE 263 50 mL: 40 Bottle × **(no price)**. **Price missing:** choose **Use our price** (₹850).
5. 1511183 LOCTITE 263 250 mL: **15 Bottle** × ₹2,550.00 = ₹38,250.00. **Not full cartons** (cartons of 10): choose **Keep as ordered**, with the note "Buyer needs exactly 15 for a maintenance shutdown".

- **Printed totals:** blank, because line 4 has no price.
- **After review:** subtotal ₹107,450.00 · GST ₹19,341.00 · grand total ₹126,791.00
- **Accepted email:** lists the removed Hylomar line and the price used on line 4.
- **Delivery instructions:** "Deliver the complete order together to the Ranjangaon plant by 20 Nov 2026. Partial deliveries are not accepted."
- **Plan:** one shipment on 20 Nov: line 1 30, line 2 20, line 4 40, line 5 15. A line kept as ordered may ship in part cartons.

## Re-upload of PO-01: automatic linking, duplicate and rejection

No new file is needed. Email or upload PO-01 again after it has been accepted.

- The customer (by GSTIN) and the Peenya address (exact match) are **both linked automatically**, and every line passes.
- **Accept** warns that PO number and customer already match an accepted order. Choose **Reject** with the reason "Duplicate of an order already accepted", which sends the rejection email.

---

## Not demonstrated, on purpose

- **Linking by sender email:** in a live demo every PO comes from the same test account, so email can't tell customers apart. A PO with a GSTIN never uses email. A PO without a GSTIN would link to the first customer created.
- **Keep customer tax rate:** available on PO-02 line 4 if the presenter wants to show it. The scripted path uses our 18%.
- **Remove line for a price mismatch:** available on PO-02 lines 2 and 3; the scripted path keeps both lines.
- **Delivery schedules that need clarification, and receiving limits:** dropped to keep five files. Either can return by changing one delivery instruction.

## Catalog reference (restored by Reset Demo Data)

All products carry 18% GST. Discounts: 2% from 100 units and 4% from 500 units. For TECHNOMELT: 2% from 500 kg and 4% from 2,000 kg.

- 1335884 LOCTITE 243 50 mL: ₹700 per Bottle, cartons of 10. Other units: EA, CS, Carton, Pcs.
- 1367281 LOCTITE 263 50 mL: ₹850 per Bottle, cartons of 10. Other units: EA, CS, Carton.
- 1511183 LOCTITE 263 250 mL: ₹2,550 per Bottle, cartons of 10. Other units: EA, CS, Carton.
- 848742 LOCTITE 577 50 mL: ₹710 per Bottle, cartons of 10. Other units: EA, CS, Carton.
- 1669715 LOCTITE 401 20 g: ₹420 per Bottle, cartons of 20. Other units: EA, CS, Carton, Nos.
- 271857 LOCTITE 460 20 g: ₹2,200 per Bottle, cartons of 20. Other units: EA, CS, Carton.
- 135462 LOCTITE 454 gel 20 g: ₹1,200 per Tube, cartons of 20. Other units: EA, CS, Carton.
- 2789092 TEROSON BOND 180 310 mL: ₹400 per Cartridge, cartons of 12. Other units: EA, CS, Carton. Box is added during the PO-03 review.
- 2969712 TEROSON MS 934 310 mL: ₹1,250 per Cartridge, cartons of 12. Other units: EA, CS, Carton.
- 446180 TECHNOMELT SUPRA 100: ₹500 per KG, packs of 25 kg. Other unit: BAG (25 kg).
