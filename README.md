# Start Everything in One Go

Run from the project folder. It builds the frontend and serves everything from one port, with no hot reload.

```powershell
.\start.ps1
```

Open http://localhost:5003. Press Ctrl+C to stop.

# Start For First Time Backend

Run in its own terminal. Configure `backend/env/.env` first (copy `backend/env/.env.example`).

```powershell
cd backend; uv sync; uv run alembic -c alembic.ini upgrade head; uv run uvicorn po_automation.main:app --host 127.0.0.1 --port 8000 --reload
```

# Start For First Time Frontend

Run in a second terminal.

```powershell
cd frontend; pnpm install; pnpm dev
```

Open http://localhost:5173. The frontend proxies `/api` to the backend on port 8000.

# Start Backend

Run the migration only after pulling new migrations.

```powershell
cd backend; uv run uvicorn po_automation.main:app --host 127.0.0.1 --port 8000 --reload
```

# Start Frontend

```powershell
cd frontend; pnpm dev
```

## Drop and create a new database

This deletes all data. The database name is `po_automation`, as in `APP_DATABASE_URL` in `backend/env/.env`.

Stop the backend first. Then drop and create the database:

```powershell
mysql -u YOUR_USER -p -e "DROP DATABASE IF EXISTS po_automation; CREATE DATABASE po_automation CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
```

Create the tables:

```powershell
cd backend; uv run alembic -c alembic.ini upgrade head
```

Start the backend again. To load the product catalog, see "Product images" below.

## Product images

Runtime product images are stored in `backend/data/product-images/`. The original demo files are in `assets/products/`.
Create/edit products on the Products screen to upload, replace, or remove an image. PNG, JPEG, and WebP files up to 5 MB and 16 megapixels are supported.

After importing `backend/seeds/products.sql`, run from `backend`:

```powershell
uv run --locked alembic upgrade head
uv run --locked python -m po_automation.features.products.seed_images
```

Reset Demo Data restores the catalog and its original images, then removes unused image files. Missing preset files are logged and use the placeholder.
The storage directory can be changed with `APP_PRODUCT_IMAGE_DIR`. Keep it alongside the database when backing up the application.

## Sample purchase orders

Download Sample PDFs generates a fresh ZIP through `/api/v1/demo/purchase-orders.zip`.
It contains exactly two PDFs: PO 01 is a clean five-line order; PO 02 is a seven-line review walkthrough
with one clean line, a price/discount mismatch, case-to-bottle conversion, a packing quantity issue,
a tax mismatch, a missing product code, and an unsupported product. Both use the same customer.
Process PO 01 first to create the customer once, then use PO 02 for the review demonstration.
The included `purchase-orders.md` gives the actions and expected totals without annotating the customer PDFs.
The single source is `backend/src/po_automation/features/demo/sample-orders.json`.
Its PO date is the template anchor. All dates use today's date in Asia/Kolkata as the reference when downloaded. Delivery dates move to weekdays, preserving the sequence of separate drops. The same resolved dates appear in headers, instructions, and the review guide.
PO dates and illustrative buyer/supplier GST numbers appear on every PDF. The review guide in the ZIP describes the deliberate remaining discrepancies.

To reproduce a presentation's files with a fixed reference date, run from `backend`:

```powershell
uv run --locked python ../scripts/demo-samples/render_pdfs.py --reference-date 2026-11-07 --output ../output/pdf/purchase-orders.zip
```

Omit `--reference-date` to use the current India date. Editing the shared JSON updates both the application download and this command.

## Purchase order file formats

Manual uploads, the contact form, and email attachments accept PDF (`.pdf`), Word (`.docx`), and Excel (`.xlsx`) files, up to 5 MB per file by default (configurable with APP_DOCUMENT_MAX_UPLOAD_BYTES). Legacy `.doc` and `.xls` files must be saved as `.docx` and `.xlsx`. Text, CSV, JSON, and macro-enabled Office files are not accepted.

The review panel displays PDFs, renders Word documents in an isolated preview, and shows visible Excel worksheets in a read-only grid with sheet switching. Hidden worksheets are excluded from preview and extraction. Browser Office previews can differ from Word/Excel print layout; the original file is always downloadable. Formulas are not calculated and macros are not executed. Scanned/image-only documents still need a readable text layer for extraction.
