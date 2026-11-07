"""Demo purchase orders: master data, the 30 orders, their amounts and the flags each one should raise.

One source for the content document and, later, the PDFs. Amounts are calculated here, never typed.

    uv run --project backend python scripts/demo-samples/purchase_orders.py          # writes the document
    uv run --project backend python scripts/demo-samples/purchase_orders.py --check  # also checks every flag
"""

import sys
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

D = Decimal
CENT = D("0.01")
TAX_RATE = D("18")
OUTPUT = Path(__file__).resolve().parents[2] / "demo-samples" / "purchase-orders.md"

# ---------------------------------------------------------------------------------------------- master data


@dataclass(frozen=True)
class Product:
    sku: str
    name: str
    uom: str
    shipper_size: int
    list_price: Decimal
    hsn: str
    pack_size: str
    slabs: tuple[tuple[Decimal, Decimal | None, Decimal], ...] = ()


PRODUCTS = {
    p.sku: p
    for p in (
        Product("L243-50", "LOCTITE 243 Threadlocker, Medium Strength", "Bottle", 10, D("850"), "35069190", "50 ml",
                ((D("50"), D("99"), D("3")), (D("100"), None, D("5")))),
        Product("L270-50", "LOCTITE 270 Threadlocker, High Strength", "Bottle", 10, D("900"), "35069190", "50 ml"),
        Product("L638-50", "LOCTITE 638 Retaining Compound", "Bottle", 10, D("950"), "35069190", "50 ml",
                ((D("50"), None, D("4")),)),
        Product("L401-20", "LOCTITE 401 Instant Adhesive", "Tube", 20, D("420"), "35069190", "20 g",
                ((D("100"), D("199"), D("5")), (D("200"), None, D("8")))),
        Product("L5900-300", "LOCTITE SI 5900 Flange Sealant", "Cartridge", 12, D("1180"), "32141000", "300 ml"),
        Product("L7063-400", "LOCTITE SF 7063 Parts Cleaner", "Can", 12, D("520"), "34029099", "400 ml aerosol",
                ((D("96"), None, D("6")),)),
        Product("T9120-310", "TEROSON MS 9120 SF Sealant and Adhesive", "Cartridge", 12, D("690"), "32141000",
                "310 ml", ((D("48"), None, D("5")),)),
        Product("BC750-20", "BONDERITE C-NE 750 Alkaline Cleaner", "Can", 1, D("4400"), "34029099", "20 kg",
                ((D("10"), None, D("5")),)),
    )
}


@dataclass(frozen=True)
class Address:
    location: str
    text: str


@dataclass(frozen=True)
class Customer:
    key: str
    name: str
    gstin: str
    email: str
    office: str  # Registered office: buyer and bill-to address.
    addresses: tuple[Address, ...] = ()  # First is the default; empty for customers not in the master.
    in_master: bool = True


SUPPLIER_NAME = "Henkel Adhesives Technologies India Pvt. Ltd."
SUPPLIER_ADDRESS = "Henkel House, Off Western Express Highway\nGoregaon East, Mumbai, Maharashtra 400063"
SUPPLIER_GSTIN = "27AAACH1234B1ZB"

CUSTOMERS = {
    c.key: c
    for c in (
        Customer("VAC", "Vardhan Auto Components Pvt. Ltd.", "27AAACV4821K1Z3", "purchase@vardhanauto.in",
                 "Plot 18, Bhosari Industrial Estate\nPune, Maharashtra 411026",
                 (Address("Chakan Plant 2", "Plant 2 Receiving Bay\nPlot 42, Auto Components Park\n"
                                            "Chakan, Pune, Maharashtra 410501"),
                  Address("Bhosari Plant", "Stores, Gate 3\nPlot 18, Bhosari Industrial Estate\n"
                                           "Pune, Maharashtra 411026"))),
        Customer("KPE", "Kaveri Precision Engineering Pvt. Ltd.", "29AABCK7314M1Z8", "procurement@kaveriprecision.in",
                 "No. 41, 2nd Main, Peenya Industrial Area Phase 2\nBengaluru, Karnataka 560058",
                 (Address("Peenya Works", "Unit 3, Peenya Industrial Area Phase 2\nBengaluru, Karnataka 560058"),)),
        Customer("PEM", "Prakash Electronics Manufacturing Ltd.", "33AAECP2209Q1Z1", "po@prakashelectronics.in",
                 "14, Mount Road, Teynampet\nChennai, Tamil Nadu 600018",
                 (Address("Sriperumbudur Plant", "Building B, SIPCOT Industrial Park\n"
                                                 "Sriperumbudur, Tamil Nadu 602105"),)),
        Customer("HPS", "Horizon Packaging Solutions LLP", "24AAJFH5530R1Z6", "buying@horizonpack.in",
                 "702, Shapath Hexa, S. G. Highway\nAhmedabad, Gujarat 380054",
                 (Address("Sanand Unit", "Shed 14, GIDC Estate\nSanand, Gujarat 382110"),)),
        Customer("SHA", "Shakti Home Appliances Pvt. Ltd.", "09AACCS8812D1Z4", "purchase@shaktihome.in",
                 "C-56, Sector 63\nNoida, Uttar Pradesh 201301",
                 (Address("Noida Factory", "Plot C-56, Sector 63\nNoida, Uttar Pradesh 201301"),)),
        Customer("OPE", "Orion Pump Engineering Pvt. Ltd.", "33AAACO6631F1Z9", "stores@orionpumps.in",
                 "212, Avinashi Road, Peelamedu\nCoimbatore, Tamil Nadu 641004",
                 (Address("Kalapatti Works", "SF No. 212, Kalapatti Road\nCoimbatore, Tamil Nadu 641048"),)),
        # Not in the customer master: these orders raise New customer.
        Customer("NWI", "Nilgiri Woodcraft Industries", "29AAFFN3307H1Z2", "accounts@nilgiriwoodcraft.in",
                 "88, Hebbal Industrial Area\nMysuru, Karnataka 570016", in_master=False),
        Customer("GVE", "GreenVolt Energy Systems Pvt. Ltd.", "36AAGCG5512J1Z7", "scm@greenvolt.in",
                 "Plot 9, IDA Pashamylaram\nSangareddy, Telangana 502307", in_master=False),
        Customer("DMF", "Deccan Metal Finishers", "36AAHFD2245L1Z0", "orders@deccanmetal.in",
                 "Shed 22, IDA Cherlapally\nHyderabad, Telangana 500051", in_master=False),
        Customer("IMW", "Indus Metalworks Pvt. Ltd.", "03AAICI9918N1Z5", "purchase@indusmetalworks.in",
                 "B-17, Focal Point Phase 8\nLudhiana, Punjab 141010", in_master=False),
    )
}

# ------------------------------------------------------------------------------------------------- orders


@dataclass(frozen=True)
class Line:
    code: str | None
    qty: Decimal
    price: Decimal | None  # None: no price on the PO.
    uom: str | None = None  # None: the product's own unit.
    description: str | None = None  # Needed for codes that are not in the catalogue.
    hsn: str | None = None
    pack: str | None = None
    expected: tuple[str, ...] = ()  # Flags this line must raise.


@dataclass(frozen=True)
class Order:
    number: int
    po_number: str
    customer: str
    po_date: str
    delivery_date: str
    lines: tuple[Line, ...]
    payment_terms: str
    delivery_instructions: str
    notes: str
    ship_to: Address | None = None  # None: the customer's default address.
    buyer_name: str | None = None  # Only when the PO spells the customer differently.
    header_discount: bool = False  # The old habit: list prices on lines, discount on the total.
    request_issues: tuple[str, ...] = ()  # NEW_CUSTOMER / NEW_ADDRESS
    story: str = ""  # Why the order looks like this, for the presenter.
    demo: tuple[str, ...] = ()  # How to resolve it in the app.
    duplicate_of: int | None = None

    @property
    def clean(self) -> bool:
        return not self.request_issues and not any(line.expected for line in self.lines) and not self.duplicate_of


L = Line
NET30 = "Net 30 days from the date of invoice. Payment by NEFT/RTGS; quote the PO number on the invoice."
NET45 = "Net 45 days from receipt of goods. Payment by RTGS against original invoice and delivery challan."
NET60 = "Net 60 days from the date of invoice. Payment through the vendor portal."
ADV = "50% advance with the order confirmation, balance within 15 days of delivery."

ORDERS = (
    # ----------------------------------------------------------------------------------------- clean (1-15)
    Order(1, "VAC/PO/26-27/0412", "VAC", "2026-10-01", "2026-10-12",
          (L("L243-50", D("60"), D("824.50")), L("L638-50", D("20"), D("950")), L("BC750-20", D("4"), D("4400"))),
          NET45, "Deliver to Plant 2 Receiving Bay between 09:00 and 16:00, Monday to Saturday.",
          "Supply in sealed original packs with batch number and expiry date on every unit.",
          story="Regular monthly order for the Chakan assembly line; slab price on LOCTITE 243 already applied."),
    Order(2, "KPE-PO-2610-018", "KPE", "2026-10-02", "2026-10-09",
          (L("L401-20", D("120"), D("399")), L("L270-50", D("30"), D("900"))),
          NET30, "Unload at Unit 3 stores. Carry a copy of the PO with the delivery challan.",
          "Certificate of analysis required for each batch.",
          story="Instant adhesive for the fixture line, ordered in full shippers of 20 at the 5% slab."),
    Order(3, "PEM/MM/2026/1187", "PEM", "2026-10-03", "2026-10-14",
          (L("L7063-400", D("48"), D("520")), L("T9120-310", D("24"), D("690")), L("L5900-300", D("12"), D("1180"))),
          NET60, "Gate entry at SIPCOT Building B. Aerosol cans to be packed and labelled as per transport rules.",
          "Vendor code HN-0457. Mention the vendor code on all documents.",
          story="Cleaner and sealants for the enclosure assembly cell."),
    Order(4, "HPS/PO/2026/0418", "HPS", "2026-10-03", "2026-10-13",
          (L("T9120-310", D("96"), D("655.50")), L("L5900-300", D("24"), D("1180"))),
          NET45, "Deliver to Shed 14, GIDC Sanand. Unloading 10:00 to 17:00.",
          "Delivery against this PO only; partial deliveries need prior approval.",
          story="Sealant for the carton line; 96 cartridges qualifies for the 5% slab."),
    Order(5, "SHA/PUR/26/2291", "SHA", "2026-10-05", "2026-10-15",
          (L("L243-50", D("40"), D("850")), L("L401-20", D("60"), D("420")), L("L7063-400", D("24"), D("520"))),
          NET30, "Deliver to the Noida Factory stores. Call the stores supervisor on arrival.",
          "Material safety data sheets to accompany the first delivery.",
          story="Mixed maintenance order below every slab, so list prices apply."),
    Order(6, "OPE/ST/26-27/0336", "OPE", "2026-10-06", "2026-10-16",
          (L("L638-50", D("50"), D("912")), L("L270-50", D("20"), D("900")), L("BC750-20", D("2"), D("4400"))),
          ADV, "Deliver to Kalapatti Works, Bay 4. Forklift available.",
          "Pump shaft assembly consumables. Batch traceability required.",
          story="Exactly 50 bottles of LOCTITE 638: the first quantity of the 4% slab."),
    Order(7, "VAC/PO/26-27/0430", "VAC", "2026-10-07", "2026-10-17",
          (L("L270-50", D("40"), D("900")), L("L243-50", D("100"), D("807.50"))),
          NET45, "Deliver to Bhosari Plant, Stores Gate 3. Weekdays only.",
          "Quarterly stock for the Bhosari machining shop.",
          ship_to=CUSTOMERS["VAC"].addresses[1],
          story="Same customer, second delivery address; 100 bottles reach the 5% slab exactly."),
    Order(8, "KPE-PO-2610-027", "KPE", "2026-10-08", "2026-10-15",
          (L("BC750-20", D("10"), D("4180")), L("L7063-400", D("96"), D("488.80"))),
          NET30, "Unload at Unit 3 stores. Cans to be palletised.",
          "Pre-treatment line restocking.",
          story="Two slab boundaries at once: 10 cans of cleaner and 96 aerosol cans."),
    Order(9, "PEM/MM/2026/1203", "PEM", "2026-10-09", "2026-10-20",
          (L("L401-20", D("200"), D("386.40")), L("L243-50", D("30"), D("850"))),
          NET60, "Gate entry at SIPCOT Building B. Delivery before 15:00.",
          "Vendor code HN-0457. Mention the vendor code on all documents.",
          story="200 tubes reach the 8% top slab of LOCTITE 401."),
    Order(10, "HPS/PO/2026/0431", "HPS", "2026-10-10", "2026-10-20",
          (L("L5900-300", D("36"), D("1180")),),
          NET45, "Deliver to Shed 14, GIDC Sanand.", "Single-item order for the gearbox sealing line.",
          story="One line, three shippers of flange sealant."),
    Order(11, "SHA/PUR/26/2318", "SHA", "2026-10-12", "2026-10-22",
          (L("T9120-310", D("48"), D("655.50")), L("L638-50", D("30"), D("950")), L("L270-50", D("10"), D("900")),
           L("L401-20", D("40"), D("420"))),
          NET30, "Deliver to the Noida Factory stores. Call the stores supervisor on arrival.",
          "Annual maintenance shutdown stock.",
          story="Four lines, all in full shippers, one at a slab price."),
    Order(12, "OPE/ST/26-27/0351", "OPE", "2026-10-13", "2026-10-23",
          (L("L243-50", D("50"), D("824.50")), L("L5900-300", D("12"), D("1180"))),
          ADV, "Deliver to Kalapatti Works, Bay 4.", "Pump casing sealing.",
          story="Threadlocker at the first 3% slab."),
    Order(13, "VAC/PO/26-27/0447", "VAC", "2026-10-14", "2026-10-26",
          (L("L7063-400", D("120"), D("488.80")), L("T9120-310", D("60"), D("655.50")),
           L("BC750-20", D("6"), D("4400"))),
          NET45, "Deliver to Plant 2 Receiving Bay between 09:00 and 16:00, Monday to Saturday.",
          "Supply in sealed original packs with batch number and expiry date on every unit.",
          story="Large consumables order for Chakan, two lines at slab prices."),
    Order(14, "KPE-PO-2610-041", "KPE", "2026-10-15", "2026-10-22",
          (L("L638-50", D("80"), D("912")), L("L243-50", D("20"), D("850"))),
          NET30, "Unload at Unit 3 stores.", "Bearing fitment line.",
          story="Retaining compound at the 4% slab."),
    Order(15, "PEM/MM/2026/1219", "PEM", "2026-10-16", "2026-10-27",
          (L("L270-50", D("50"), D("900")), L("L401-20", D("100"), D("399"))),
          NET60, "Gate entry at SIPCOT Building B.", "Vendor code HN-0457.",
          buyer_name="Prakash Electronics Mfg. Ltd.",
          story="The customer abbreviates its own name; the GSTIN still identifies it."),
    # -------------------------------------------------------------------------------- with errors (16-30)
    Order(16, "KPE-PO-2610-052", "KPE", "2026-10-16", "2026-10-23",
          (L("L243-50", D("60"), D("850"), expected=("PRICE_MISMATCH",)), L("L270-50", D("20"), D("900"))),
          NET30, "Unload at Unit 3 stores.", "Urgent requirement for the new fixture line.",
          story="The buyer used the list price and missed the 3% slab for 60 bottles.",
          demo=("Line 1: Use our price (824.50) or Keep customer price.",)),
    Order(17, "PEM/MM/2026/1231", "PEM", "2026-10-17", "2026-10-28",
          (L("L222-50", D("30"), D("780"), description="LOCTITE 222 Threadlocker, Low Strength", hsn="35069190",
             pack="50 ml", uom="Bottle", expected=("NOT_SUPPLIED",)),
           L("L7063-400", D("24"), D("520"))),
          NET60, "Gate entry at SIPCOT Building B.", "Vendor code HN-0457.",
          story="LOCTITE 222 is not in our catalogue.",
          demo=("Line 1: Map product to LOCTITE 243 (L243-50), or Remove line.",)),
    Order(18, "HPS/PO/2026/0447", "HPS", "2026-10-18", "2026-10-28",
          (L("T9120-310", D("30"), D("690"), expected=("NOT_FULL_SHIPPERS",)),
           L("L5900-300", D("6"), D("1180"), expected=("BELOW_ONE_SHIPPER",))),
          NET45, "Deliver to Shed 14, GIDC Sanand.", "Top-up order for the carton line.",
          story="Quantities typed from consumption, not in shippers of 12.",
          demo=("Line 1: Apply rounded quantity (24) or Keep as ordered.",
                "Line 2: Round up to one shipper (12), Keep as ordered, or Remove line.")),
    Order(19, "SHA/PUR/26/2344", "SHA", "2026-10-19", "2026-10-29",
          (L("L401-20", D("40"), D("420"), uom="Nos", expected=("UNIT_MISMATCH",)),
           L("L243-50", D("20"), None, expected=("MISSING_PO_PRICE",))),
          NET30, "Deliver to the Noida Factory stores.", "Price for line 2 to be confirmed by the supplier.",
          story="The buyer's ERP prints Nos instead of Tube, and one price was left blank.",
          demo=("Line 1: In Products, add `Nos` with a factor of 1 for `L401-20`. In PO review, choose "
                "Confirm conversion (40 tubes at ₹420 per tube).",
                "Line 2: Use our price (850).")),
    Order(20, "NWI/PO/0093", "NWI", "2026-10-20", "2026-11-02",
          (L("T9120-310", D("24"), D("690")), L("L270-50", D("10"), D("900"))),
          ADV, "Deliver to 88, Hebbal Industrial Area, Mysuru. Unloading by hand.",
          "First order. Please register us as a customer and share your bank details.",
          ship_to=Address("Hebbal Factory", "88, Hebbal Industrial Area\nMysuru, Karnataka 570016"),
          request_issues=("NEW_CUSTOMER",),
          story="A new customer with a correct order.",
          demo=("Customer: Create customer from PO (its ship-to becomes the default address).",)),
    Order(21, "VAC/PO/26-27/0459", "VAC", "2026-10-20", "2026-10-30",
          (L("L243-50", D("40"), D("824.50"), expected=("PRICE_MISMATCH",)), L("L638-50", D("10"), D("950"))),
          NET45, "Deliver to the new finished goods warehouse at Talegaon.",
          "Our new warehouse; please update your records.",
          ship_to=Address("Talegaon Warehouse", "Finished Goods Warehouse\nGat No. 77, Talegaon MIDC Phase 2\n"
                                                 "Talegaon Dabhade, Pune, Maharashtra 410507"),
          request_issues=("NEW_ADDRESS",),
          story="A known customer ships to a new warehouse and applied the 3% slab to only 40 bottles.",
          demo=("Customer: Add address from PO.", "Line 1: Use our price (850) or Keep customer price.")),
    Order(22, "OPE/ST/26-27/0368", "OPE", "2026-10-21", "2026-10-31",
          (L(None, D("40"), D("420"), uom="Tube", description="Instant adhesive, general purpose, 20 g tube",
             hsn="35069190", pack="20 g", expected=("MISSING_CODE",)),
           L("L638-50", D("20"), D("935"), expected=("PRICE_MISMATCH",))),
          ADV, "Deliver to Kalapatti Works, Bay 4.", "Rates as per last purchase.",
          story="One line describes the product without a code; the other uses last year's price of 935.",
          demo=("Line 1: Map product to LOCTITE 401 (L401-20).", "Line 2: Use our price (950).")),
    Order(23, "GVE/SCM/26/0715", "GVE", "2026-10-22", "2026-11-05",
          (L("TRB-IX-10M", D("50"), D("1350"), description="TEROSON RB IX Butyl Sealing Tape, 10 m roll",
             hsn="40081190", pack="10 m roll", uom="Roll", expected=("NOT_SUPPLIED",)),
           L("T9120-310", D("40"), D("690"), expected=("NOT_FULL_SHIPPERS",))),
          NET30, "Deliver to Plot 9, IDA Pashamylaram. Prior appointment required.",
          "Solar panel frame sealing. New vendor registration in progress.",
          ship_to=Address("Pashamylaram Plant", "Plot 9, IDA Pashamylaram\nSangareddy, Telangana 502307"),
          request_issues=("NEW_CUSTOMER",),
          story="New customer, a product we do not supply, and a quantity not in full shippers.",
          demo=("Customer: Create customer from PO.", "Line 1: Remove line.",
                "Line 2: Apply rounded quantity (36) or Keep as ordered.")),
    Order(24, "KPE-PO-2610-066", "KPE", "2026-10-23", "2026-10-30",
          (L("L243-50", D("100"), D("850"), expected=("PRICE_MISMATCH",)),
           L("L401-20", D("120"), D("420"), expected=("PRICE_MISMATCH",))),
          NET30, "Unload at Unit 3 stores.", "Volume discount applied on the total as agreed.",
          header_discount=True,
          story="The old format: list prices on the lines and the volume discount only on the total.",
          demo=("Lines 1 and 2: Use our price (807.50 and 399); the totals then match the PO's net amount.",)),
    Order(25, "PEM/MM/2026/1248", "PEM", "2026-10-24", "2026-11-04",
          (L("L5900-300", D("8"), D("1180"), expected=("BELOW_ONE_SHIPPER",)),
           L("L7063-400", D("24"), D("520"), uom="Nos", expected=("UNIT_MISMATCH",))),
          NET60, "Gate entry at SIPCOT Building B.", "Vendor code HN-0457.",
          story="A small quantity below one shipper, and cans ordered as Nos.",
          demo=("Line 1: Round up to one shipper (12) or Keep as ordered.",
                "Line 2: In Products, add `Nos` with a factor of 1 for `L7063-400`. In PO review, choose "
                "Confirm conversion (24 cans at ₹520 per can).")),
    Order(26, "DMF/PO/26/0148", "DMF", "2026-10-25", "2026-11-04",
          (L("BC750-20", D("6"), D("4180"), expected=("PRICE_MISMATCH",)), L("L7063-400", D("12"), D("520"))),
          ADV, "Deliver to Shed 22, IDA Cherlapally. Unloading by hand.",
          "First order for the plating line pre-treatment.",
          ship_to=Address("Cherlapally Plant", "Shed 22, IDA Cherlapally\nHyderabad, Telangana 500051"),
          request_issues=("NEW_CUSTOMER",),
          story="New customer that assumed the 5% cleaner discount for 6 cans; the slab starts at 10.",
          demo=("Customer: Create customer from PO.", "Line 1: Use our price (4,400).")),
    Order(27, "HPS/PO/2026/0418", "HPS", "2026-10-26", "2026-11-05",
          (L("T9120-310", D("96"), D("655.50")), L("L5900-300", D("24"), D("1180")),
           L("L638-50", D("10"), None, expected=("MISSING_PO_PRICE",))),
          NET45, "Deliver to Shed 14, GIDC Sanand.", "Revised PO: retaining compound added.",
          duplicate_of=4,
          story="The customer re-sent PO HPS/PO/2026/0418 with one new line and no price for it.",
          demo=("Line 3: Use our price (950).",
                "Accept after order 4: the app warns that this PO number already exists for the customer.")),
    Order(28, "SHA/PUR/26/2371", "SHA", "2026-10-27", "2026-11-06",
          (L("L2400-50", D("20"), D("880"), description="LOCTITE 2400 Threadlocker, Medium Strength", hsn="35069190",
             pack="50 ml", uom="Bottle", expected=("NOT_SUPPLIED",)),
           L("T9120-310", D("50"), D("655.50"), expected=("NOT_FULL_SHIPPERS",)),
           L("L243-50", D("30"), D("850"), uom="Pcs", expected=("UNIT_MISMATCH",))),
          NET30, "Deliver to the Noida Factory stores.", "Line items as per indent IND-26-0912.",
          story="Three separate problems on one order.",
          demo=("Line 1: Map product to LOCTITE 243 (L243-50), then choose Use our price (850).",
                "Line 2: Apply rounded quantity (48).",
                "Line 3: In Products, add `Pcs` with a factor of 1 for `L243-50`. In PO review, choose "
                "Confirm conversion (30 bottles at ₹850 per bottle).")),
    Order(29, "IMW/PUR/26-27/0057", "IMW", "2026-10-28", "2026-11-09",
          (L(None, D("20"), D("950"), uom="Bottle", description="Retaining compound, high strength, 50 ml",
             hsn="35069190", pack="50 ml", expected=("MISSING_CODE",)),
           L("L270-50", D("20"), D("900"))),
          NET30, "Deliver to B-17, Focal Point Phase 8, Ludhiana.", "First order. Delivery by road transport.",
          ship_to=Address("Focal Point Works", "B-17, Focal Point Phase 8\nLudhiana, Punjab 141010"),
          request_issues=("NEW_CUSTOMER",),
          story="New customer that describes one product instead of giving its code.",
          demo=("Customer: Create customer from PO.", "Line 1: Map product to LOCTITE 638 (L638-50).")),
    Order(30, "VAC/PO/26-27/0471", "VAC", "2026-10-29", "2026-11-09",
          (L("L243-50", D("45"), D("824.50"), expected=("PRICE_MISMATCH", "NOT_FULL_SHIPPERS")),
           L("L5900-300", D("12"), None, expected=("MISSING_PO_PRICE",)),
           L("L401-20", D("10"), D("420"), expected=("BELOW_ONE_SHIPPER",)),
           L("BC750-20", D("3"), D("4400"))),
          NET45, "Deliver to Plant 2 Receiving Bay between 09:00 and 16:00, Monday to Saturday.",
          "Emergency order raised by the night shift.",
          story="A hurried order: wrong slab price, an odd quantity, a missing price and a small quantity.",
          demo=("Line 1: Use our price (850), then Apply rounded quantity (40) or Keep as ordered.",
                "Line 2: Use our price (1,180).", "Line 3: Round up to one shipper (20) or Remove line.")),
)

# ---------------------------------------------------------------------------------------------- calculation


def money(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def expected_price(product: Product, qty: Decimal) -> Decimal:
    for low, high, pct in product.slabs:
        if qty >= low and (high is None or qty <= high):
            return money(product.list_price * (100 - pct) / 100)
    return money(product.list_price)


@dataclass
class Totals:
    subtotal: Decimal
    discount: Decimal
    tax: Decimal
    grand: Decimal
    amounts: list[Decimal | None] = field(default_factory=list)


def totals(order: Order) -> Totals:
    amounts = [money(line.qty * line.price) if line.price is not None else None for line in order.lines]
    subtotal = sum((amount for amount in amounts if amount is not None), D("0"))
    discount = D("0")
    if order.header_discount:
        # The discount the customer meant: list price less our slab price, shown only on the total.
        discount = sum(
            (money(line.qty * (line.price - expected_price(PRODUCTS[line.code], line.qty)))
             for line in order.lines if line.code in PRODUCTS and line.price is not None),
            D("0"),
        )
    tax = money((subtotal - discount) * TAX_RATE / 100)
    return Totals(subtotal, discount, tax, subtotal - discount + tax, amounts)


def describe(line: Line) -> tuple[str, str, str, str]:
    """Description, unit, HSN and pack size as printed on the PO."""
    product = PRODUCTS.get(line.code or "")
    return (
        line.description or product.name,
        line.uom or product.uom,
        line.hsn or product.hsn,
        line.pack or product.pack_size,
    )


def pdf_path(order: Order) -> str:
    """Where the order's PDF lives under demo-samples/: correct and erroneous orders in separate folders."""
    customer = (order.buyer_name or CUSTOMERS[order.customer].name).split(" Pvt.")[0].split(" Ltd.")[0]
    folder = "1-correct" if order.clean else "2-with-errors"
    return f"{folder}/PO-{order.number:02d}_" + "_".join(customer.replace(".", "").split()) + ".pdf"


def ship_to(order: Order) -> Address:
    return order.ship_to or CUSTOMERS[order.customer].addresses[0]


# ----------------------------------------------------------------------------------------------- checking


def check() -> None:
    """Run every line through the app's own rules and compare with the flags each order should raise."""
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend" / "src"))
    from po_automation.features.line_checks.rules import (  # noqa: PLC0415
        DiscountSlabTerms,
        ProductTerms,
        check_line,
        line_issues,
    )

    terms = {
        sku.lower(): ProductTerms(i, p.list_price, p.shipper_size,
                                  tuple(DiscountSlabTerms(lo, hi, pct) for lo, hi, pct in p.slabs), p.uom)
        for i, (sku, p) in enumerate(PRODUCTS.items(), start=1)
    }
    known = {c.gstin: c for c in CUSTOMERS.values() if c.in_master}
    problems = []
    for order in ORDERS:
        for number, line in enumerate(order.lines, start=1):
            _, uom, _, _ = describe(line)
            result = check_line(line.code, line.qty, line.price, terms.get((line.code or "").lower()), uom)
            got = tuple(line_issues(result.product_match_status, result.price_status, result.quantity_status,
                                    result.unit_status))
            if got != line.expected:
                problems.append(f"Order {order.number} line {number}: expected {line.expected}, got {got}")
        customer = known.get(CUSTOMERS[order.customer].gstin)
        address = ship_to(order).text
        issues = () if customer else ("NEW_CUSTOMER",)
        if customer and all(" ".join(a.text.split()).lower() != " ".join(address.split()).lower()
                            for a in customer.addresses):
            issues = ("NEW_ADDRESS",)
        if issues != order.request_issues:
            problems.append(f"Order {order.number}: expected {order.request_issues}, got {issues}")
    clean = sum(order.clean for order in ORDERS)
    if problems:
        raise SystemExit("\n".join(problems))
    print(f"All {len(ORDERS)} orders raise exactly their intended flags ({clean} clean, {len(ORDERS) - clean} with errors).")


# ---------------------------------------------------------------------------------------------- rendering

ISSUE_NAMES = {
    "PRICE_MISMATCH": "Price mismatch",
    "MISSING_PO_PRICE": "No price on PO",
    "NOT_SUPPLIED": "Not supplied",
    "MISSING_CODE": "Missing product code",
    "NOT_FULL_SHIPPERS": "Not full shippers",
    "BELOW_ONE_SHIPPER": "Below one shipper",
    "UNIT_MISMATCH": "Conversion required",
    "NEW_CUSTOMER": "New customer",
    "NEW_ADDRESS": "New delivery address",
    "DUPLICATE": "Duplicate PO number",
}


def inr(value: Decimal | None, places: int = 2) -> str:
    """Indian digit grouping: 1,23,456.78."""
    if value is None:
        return "—"
    text = f"{value:.{places}f}"
    whole, _, fraction = text.partition(".")
    sign = "-" if whole.startswith("-") else ""
    whole = whole.lstrip("-")
    if len(whole) > 3:
        head, tail = whole[:-3], whole[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        whole = ",".join([head, *groups, tail]) if head else ",".join([*groups, tail])
    return f"{sign}{whole}.{fraction}"


def qty(value: Decimal) -> str:
    return f"{value.normalize():f}"


def date(text: str) -> str:
    year, month, day = text.split("-")
    months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
    return f"{int(day):02d} {months[int(month) - 1]} {year}"


def br(text: str) -> str:
    return text.replace("\n", "<br>")


def order_issues(order: Order) -> list[str]:
    issues = list(order.request_issues)
    for line in order.lines:
        issues.extend(issue for issue in line.expected if issue not in issues)
    if order.duplicate_of:
        issues.append("DUPLICATE")
    return issues


def anchor(order: Order) -> str:
    return f"po-{order.number:02d}"


def render() -> str:
    out = []
    add = out.append
    clean = [o for o in ORDERS if o.clean]
    errors = [o for o in ORDERS if not o.clean]
    add("# Demo purchase orders\n")
    add("*Content for the 30 demo PO PDFs, generated from `scripts/demo-samples/purchase_orders.py`. Every amount "
        "is calculated by that script and every expected flag is checked against the app's own line-check rules "
        "(`--check`). Edit the script, not this file.*\n")
    add(f"**{len(clean)} orders are correct** and can be accepted as they are. **{len(errors)} orders contain "
        "intentional errors**, each with the flags it raises and how to resolve them in the app.\n")
    add("## Contents\n")
    add("1. [Before the demo: master data](#master-data)")
    add("2. [Order index](#order-index)")
    add("3. [Find an order by issue](#find-an-order-by-issue)")
    add("4. [Correct orders (1–15)](#correct-orders)")
    add("5. [Orders with errors (16–30)](#orders-with-errors)\n")
    add("The PDFs are in `1-correct/` (orders 01–15) and `2-with-errors/` (orders 16–30), named by order number and "
        "customer, for example `2-with-errors/PO-30_Vardhan_Auto_Components.pdf`. Regenerate them with "
        "`scripts/demo-samples/render_pdfs.py`.\n")

    add("## Master data\n")
    new = ", ".join(c.name for c in CUSTOMERS.values() if not c.in_master)
    add("Enter these on the Products and Customers screens before a demo; the correct orders rely on them exactly. "
        f"{new} also send orders but are deliberately **not** entered: they demonstrate *New customer*.\n")
    add("### Products\n")
    add("| SKU | Name | Unit | Units per shipper | List price (₹) | Discount slabs |")
    add("|---|---|---|---|---|---|")
    for p in PRODUCTS.values():
        slabs = "; ".join(f"{qty(lo)}–{qty(hi)}: {qty(pct)}%" if hi else f"{qty(lo)} and above: {qty(pct)}%"
                          for lo, hi, pct in p.slabs) or "—"
        add(f"| {p.sku} | {p.name}, {p.pack_size} | {p.uom} | {p.shipper_size} | {inr(p.list_price)} | {slabs} |")
    add("\n### Customers\n")
    add("| Customer | GSTIN | Contact email | Location name | Address (enter exactly as shown) |")
    add("|---|---|---|---|---|")
    for c in CUSTOMERS.values():
        if not c.in_master:
            continue
        for i, a in enumerate(c.addresses):
            default = " *(default)*" if i == 0 and len(c.addresses) > 1 else ""
            first = i == 0
            add(f"| {c.name if first else ''} | {c.gstin if first else ''} | {c.email if first else ''} | "
                f"{a.location}{default} | {br(a.text)} |")

    add("\n## Order index\n")
    add("| No. | PDF | PO number | Customer | Date | Lines | Grand total (₹) | Type | Issues |")
    add("|---|---|---|---|---|---|---|---|---|")
    for o in ORDERS:
        t = totals(o)
        kind = "Correct" if o.clean else "Errors"
        issues = ", ".join(ISSUE_NAMES[i] for i in order_issues(o)) or "—"
        add(f"| [{o.number:02d}](#{anchor(o)}) | [PDF]({pdf_path(o)}) | {o.po_number} | {o.buyer_name or CUSTOMERS[o.customer].name} | "
            f"{date(o.po_date)} | {len(o.lines)} | {inr(t.grand)} | {kind} | {issues} |")

    add("\n## Find an order by issue\n")
    add("| Issue | Blocks Accept? | Orders |")
    add("|---|---|---|")
    for issue, label in ISSUE_NAMES.items():
        found = [o for o in ORDERS if issue in order_issues(o)]
        links = ", ".join(f"[{o.number:02d}](#{anchor(o)})" for o in found)
        blocks = "Confirmation" if issue == "DUPLICATE" else "Yes"
        add(f"| {label} | {blocks} | {links} |")

    for title, slug, group in (("Correct orders", "correct-orders", clean), ("Orders with errors",
                                                                             "orders-with-errors", errors)):
        add(f"\n## {title}\n")
        if slug == "correct-orders":
            add("Each of these matches the master data: line prices already include any slab discount, quantities "
                "are in full shippers, units are the product's unit and the delivery address is the customer's "
                "saved address. Upload, check that no flag is raised, and accept.\n")
        else:
            add("Each of these contains the errors listed under *What the app should show*. Several orders "
                "combine issues so one upload shows more than one resolution.\n")
        for o in group:
            add(render_order(o))
    return "\n".join(out) + "\n"


def render_order(o: Order) -> str:
    c = CUSTOMERS[o.customer]
    s = ship_to(o)
    t = totals(o)
    out = [f'<a id="{anchor(o)}"></a>', f"### {o.number:02d} · {o.po_number} · {o.buyer_name or c.name}\n"]
    add = out.append
    add(f"*{o.story}*  ")
    add(f"PDF: [`{pdf_path(o)}`]({pdf_path(o)})\n")
    add("| Field | Value |")
    add("|---|---|")
    rows = [
        ("PO number (`po_number`)", o.po_number),
        ("PO date (`po_date`)", date(o.po_date)),
        ("Requested delivery (`requested_delivery_date`)", date(o.delivery_date)),
        ("Currency (`currency`)", "INR"),
        ("Buyer (`buyer_name`, `buyer_address`, `buyer_gstin`)", f"**{o.buyer_name or c.name}**<br>{br(c.office)}"
                                                                 f"<br>GSTIN {c.gstin}"),
        ("Supplier (`supplier_name`, `supplier_address`, `supplier_gstin`)",
         f"**{SUPPLIER_NAME}**<br>{br(SUPPLIER_ADDRESS)}<br>GSTIN {SUPPLIER_GSTIN}"),
        ("Bill to (`bill_to_name`, `bill_to_address`)", f"**{o.buyer_name or c.name}**<br>{br(c.office)}"),
        ("Ship to (`ship_to_name`, `ship_to_address`)", f"**{s.location}**<br>{br(s.text)}"),
        ("Contact email (sender for email demos)", c.email),
    ]
    for name, value in rows:
        add(f"| {name} | {value} |")
    add("\n| Line | Product code | Description | HSN | Quantity | Unit | Pack size | Unit price (₹) | Tax % | "
        "Amount (₹) |")
    add("|---|---|---|---|---|---|---|---|---|---|")
    for number, (line, amount) in enumerate(zip(o.lines, t.amounts, strict=True), start=1):
        description, uom, hsn, pack = describe(line)
        add(f"| {number} | {line.code or '—'} | {description} | {hsn} | {qty(line.qty)} | {uom} | {pack} | "
            f"{inr(line.price)} | {qty(TAX_RATE)} | {inr(amount)} |")
    add("\n| Totals | ₹ |")
    add("|---|---|")
    add(f"| Subtotal (`subtotal`) | {inr(t.subtotal)} |")
    add(f"| Discount (`discount_amount`) | {inr(t.discount)} |")
    add(f"| Tax rate (`tax_rate`) | {qty(TAX_RATE)}% |")
    add(f"| Tax (`tax_amount`) | {inr(t.tax)} |")
    add(f"| **Grand total (`grand_total`)** | **{inr(t.grand)}** |")
    add(f"\n**Payment terms:** {o.payment_terms}  ")
    add(f"**Delivery instructions:** {o.delivery_instructions}  ")
    add(f"**Notes:** {o.notes}\n")
    if not o.clean:
        add("**What the app should show**\n")
        for issue in o.request_issues:
            add(f"- Request: {ISSUE_NAMES[issue]}")
        for number, line in enumerate(o.lines, start=1):
            if line.expected:
                add(f"- Line {number}: " + ", ".join(ISSUE_NAMES[i] for i in line.expected))
        if o.duplicate_of:
            add(f"- On Accept: {ISSUE_NAMES['DUPLICATE']} (same number as order "
                f"[{o.duplicate_of:02d}](#po-{o.duplicate_of:02d}))")
        add("\n**How to resolve it**\n")
        for step in o.demo:
            add(f"- {step}")
        add("")
    add("[Back to the order index](#order-index)\n")
    return "\n".join(out)


SEED = Path(__file__).resolve().parents[2] / "backend" / "seeds" / "demo-pdf-products.sql"


def sql_text(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def seed_sql() -> str:
    """Products and their slabs as a re-runnable MySQL script; run by hand, never by a migration."""
    skus = ", ".join(sql_text(p.sku) for p in PRODUCTS.values())
    out = [
        "-- Product master for the demo purchase orders (demo-samples/purchase-orders.md).",
        "-- Generated by scripts/demo-samples/purchase_orders.py. Edit PRODUCTS there and regenerate.",
        "-- Run by hand against an upgraded database (alembic head):",
        "--     mysql -u <user> -p <database> < backend/seeds/demo-pdf-products.sql",
        "-- Re-runnable: products are updated by SKU and their slabs replaced. Other products are not touched.",
        "",
        "START TRANSACTION;",
        "",
        "INSERT INTO products (sku, name, uom, shipper_size, list_price) VALUES",
    ]
    rows = [
        f"    ({sql_text(p.sku)}, {sql_text(f'{p.name}, {p.pack_size}')}, {sql_text(p.uom)}, {p.shipper_size}, "
        f"{p.list_price:.4f})"
        for p in PRODUCTS.values()
    ]
    out.append(",\n".join(rows))
    out += [
        "ON DUPLICATE KEY UPDATE",
        "    name = VALUES(name),",
        "    uom = VALUES(uom),",
        "    shipper_size = VALUES(shipper_size),",
        "    list_price = VALUES(list_price);",
        "",
        "DELETE s FROM product_discount_slabs AS s",
        "JOIN products AS p ON p.id = s.product_id",
        f"WHERE p.sku IN ({skus});",
        "",
        "INSERT INTO product_discount_slabs (product_id, min_quantity, max_quantity, discount_pct)",
    ]
    slabs = [
        f"SELECT id, {lo:.3f}, {f'{hi:.3f}' if hi is not None else 'NULL'}, {pct:.2f} FROM products "
        f"WHERE sku = {sql_text(p.sku)}"
        for p in PRODUCTS.values()
        for lo, hi, pct in p.slabs
    ]
    out.append("\nUNION ALL ".join(slabs) + ";")
    out += ["", "COMMIT;", ""]
    return "\n".join(out)


if __name__ == "__main__":
    if "--check" in sys.argv:
        check()
    OUTPUT.write_text(render(), encoding="utf-8", newline="\n")
    print(f"Wrote {OUTPUT}")
    SEED.parent.mkdir(exist_ok=True)
    SEED.write_text(seed_sql(), encoding="utf-8", newline="\n")
    print(f"Wrote {SEED}")
