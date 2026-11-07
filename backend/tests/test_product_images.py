"""Images follow product saves and full demo resets using isolated file storage."""

import json
from io import BytesIO
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import select
from test_products_api import application as product_application
from test_products_api import product_body

from po_automation.infra.database.models.products import Product

application = product_application


def test_separate_storage_instances_serialize_image_mutations(tmp_path):
    from filelock import Timeout

    from po_automation.features.products.images import ProductImageStorage

    first = ProductImageStorage(tmp_path / "images", tmp_path / "presets")
    second = ProductImageStorage(tmp_path / "images", tmp_path / "presets")
    with first.lock:
        with pytest.raises(Timeout):
            with second.lock.acquire(timeout=0):
                pytest.fail("Image mutations must wait for the active writer.")
    with second.lock.acquire(timeout=0):
        assert second.root == first.root


def image_bytes(color="red", format="PNG"):
    output = BytesIO()
    Image.new("RGB", (24, 32), color).save(output, format=format)
    return output.getvalue()


def test_response_failure_after_commit_keeps_the_referenced_file(application, monkeypatch):
    from po_automation.features.products.contracts import ProductInput

    client, factory = application
    service = client.app.state.product_service

    def fail_response(_product_id):
        raise RuntimeError("Read failed after commit")

    monkeypatch.setattr(service, "get_product", fail_response)
    with pytest.raises(RuntimeError, match="Read failed"):
        service.save_with_image(ProductInput.model_validate(product_body()), None, image_bytes(), False)
    with factory() as session:
        product = session.scalar(select(Product))
        assert product is not None
        assert service.images.path(product.image_file).is_file()


def upload(client, body, product_id=None, blob=None, remove=False):
    return client.request(
        "PUT" if product_id else "POST",
        f"/api/v1/products/{product_id}/with-image" if product_id else "/api/v1/products/with-image",
        data={"body": json.dumps(body), "remove_image": str(remove).lower()},
        files={"image": ("picture.png", blob, "image/png")} if blob is not None else None,
    )


def test_create_replace_remove_and_failed_save_preserve_images(application):
    client, factory = application
    body = product_body()
    created = upload(client, body, blob=image_bytes())
    assert created.status_code == 201, created.text
    product = created.json()
    original_url = product["imageUrl"]
    original = client.get(original_url)
    assert original.status_code == 200
    assert original.headers["content-type"] == "image/png"
    with factory() as session:
        first_file = session.get(Product, product["id"]).image_file
    storage = client.app.state.product_service.images
    assert storage.path(first_file).is_file()
    failed = upload(client, body, product["id"], blob=b"fake png")
    assert failed.status_code == 422
    assert client.get(original_url).content == original.content
    duplicate = upload(client, body, blob=image_bytes("green"))
    assert duplicate.status_code == 409
    assert len(list(storage.root.glob("*.png"))) == 1
    replacement = upload(client, body, product["id"], blob=image_bytes("blue", "JPEG"))
    assert replacement.status_code == 200, replacement.text
    assert replacement.json()["imageUrl"] != original_url
    assert not storage.path(first_file).exists()
    assert client.get(replacement.json()["imageUrl"]).content != original.content
    # Normal JSON edits retain the image.
    edited = client.put(f"/api/v1/products/{product['id']}", json={**body, "name": "Edited"})
    assert edited.json()["imageUrl"] == replacement.json()["imageUrl"]
    removed = upload(client, body, product["id"], remove=True)
    assert removed.status_code == 200
    assert removed.json()["imageUrl"] is None
    assert not list(storage.root.glob("*.png"))


@pytest.mark.parametrize(
    "blob,status",
    [(b"x" * (5 * 1024 * 1024 + 1), 413), (b"<svg />", 422), (b"", 422)],
    ids=["oversized", "svg", "empty"],
)
def test_invalid_upload_creates_no_product(application, blob, status):
    client, _ = application
    response = upload(client, product_body(), blob=blob)
    assert response.status_code == status, response.text
    assert client.get("/api/v1/products").json()["total"] == 0


def reset(client):
    with TestClient(client.app, client=("127.0.0.1", 50100)) as local:
        response = local.post("/api/v1/demo/reset", json={"scope": "all", "confirmation": "RESET"})
        assert response.status_code == 200, response.text
        return response.json()


def test_seed_and_repeated_reset_restore_all_original_files(application, monkeypatch):
    client, factory = application
    reset(client)
    service = client.app.state.product_service
    original = client.get("/api/v1/products").json()["items"]
    assert len(original) == 10
    originals = {p["sku"]: client.get(p["imageUrl"]).content for p in original}
    assert all(originals.values())
    first = original[0]
    body = client.get(f"/api/v1/products/{first['id']}").json()
    body = {key: body[key] for key in ("sku", "name", "uom", "shipperSize", "listPrice", "taxRate")}
    assert upload(client, body, first["id"], blob=image_bytes()).status_code == 200
    assert upload(client, product_body(sku="CUSTOM"), blob=image_bytes()).status_code == 201
    orphan = service.images.stage(image_bytes())
    original_unlink = Path.unlink

    def fail_one(path, *args, **kwargs):
        if path.name == orphan:
            raise OSError("File temporarily busy")
        return original_unlink(path, *args, **kwargs)

    monkeypatch.setattr(Path, "unlink", fail_one)
    assert reset(client)["fileCleanupFailures"] == 1
    monkeypatch.setattr(Path, "unlink", original_unlink)
    assert reset(client)["fileCleanupFailures"] == 0
    restored = client.get("/api/v1/products").json()["items"]
    assert {p["sku"]: client.get(p["imageUrl"]).content for p in restored} == originals
    assert len(list(service.images.root.glob("*.png"))) == 10
    service.seed_images()
    service.seed_images()
    assert len(list(service.images.root.glob("*.png"))) == 10
    # Another app/service instance serves the files already referenced in the DB.
    from po_automation.features.products.service import ProductService

    reopened = ProductService(factory, service.images)
    assert reopened.image_path(restored[0]["id"]).read_bytes() == originals[restored[0]["sku"]]


def test_missing_seed_file_and_broken_runtime_image_use_no_reference_or_404(application, tmp_path):
    client, _ = application
    service = client.app.state.product_service
    service.images.presets = tmp_path / "missing-presets"
    reset(client)
    assert all(row["imageUrl"] is None for row in client.get("/api/v1/products").json()["items"])
    product = upload(client, product_body(), blob=image_bytes()).json()
    service.image_path(product["id"]).unlink()
    assert client.get(product["imageUrl"]).status_code == 404
