# Start the Application

Run from the project folder:

```powershell
.\start.ps1
```

Open http://localhost:5003.
Press Ctrl+C to stop.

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
The single source is `backend/src/po_automation/features/demo/sample-orders.json`.
Its PO date is the template anchor. All dates use today's date in Asia/Kolkata as the reference when downloaded. Delivery dates move to weekdays, preserving the sequence of separate drops. The same resolved dates appear in headers, instructions, and the review guide.
PO dates and illustrative buyer/supplier GST numbers appear on every PDF. The review guide in the ZIP describes the deliberate remaining discrepancies.

To reproduce a presentation's files with a fixed reference date, run from `backend`:

```powershell
uv run --locked python ../scripts/demo-samples/render_pdfs.py --reference-date 2026-11-07 --output ../output/pdf/purchase-orders.zip
```

Omit `--reference-date` to use the current India date. Editing the shared JSON updates both the application download and this command.
