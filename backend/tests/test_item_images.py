"""Request lines, order lines and plan lines carry the image address of their product."""

import pytest
from sqlalchemy import select
from test_delivery_plans_api import accept_order, planning_app  # noqa: F401
from test_po_review_api import application as review_application
from test_po_review_api import create_request

from po_automation.infra.database.models.products import Product

application = review_application


def give_image(factory, sku: str, file_name: str) -> int:
    with factory.begin() as session:
        product = session.scalar(select(Product).where(Product.sku == sku))
        product.image_file = file_name
        return product.id


@pytest.mark.parametrize("remote", [False, True])
def test_request_and_order_lines_carry_the_image_of_their_product(application, remote) -> None:
    client, factory, *_ = application
    product_id = give_image(factory, "HC-1N", "a" * 32 + ".png")
    image_url = f"/api/v1/products/{product_id}/image?v={'a' * 32}.png"
    if remote:
        image_url = "https://ik.imagekit.io/example/product.png"
        with factory.begin() as session:
            product = session.get(Product, product_id)
            product.image_file = None
            product.image_url = image_url
    request_id, _ = create_request(application)

    request = client.get(f"/api/v1/requests/{request_id}").json()
    # Line 2 (DEV-20) has no image, so only line 1 is listed.
    assert request["productImages"] == {"1": image_url}

    accepted = client.post(f"/api/v1/requests/{request_id}/accept")
    assert accepted.status_code == 200, accepted.text
    order = client.get(f"/api/v1/purchase-orders/{accepted.json()['purchaseOrderId']}").json()
    assert order["productImages"] == request["productImages"]


def test_an_order_line_follows_a_replaced_image(application) -> None:
    client, factory, *_ = application
    product_id = give_image(factory, "HC-1N", "a" * 32 + ".png")
    request_id, _ = create_request(application)
    order_id = client.post(f"/api/v1/requests/{request_id}/accept").json()["purchaseOrderId"]

    give_image(factory, "HC-1N", "b" * 32 + ".png")

    order = client.get(f"/api/v1/purchase-orders/{order_id}").json()
    assert order["productImages"] == {"1": f"/api/v1/products/{product_id}/image?v={'b' * 32}.png"}


def test_plan_lines_carry_the_image_or_none(planning_app) -> None:  # noqa: F811
    client, factory, *_ = planning_app
    product_id = give_image(factory, "HC-1N", "c" * 32 + ".png")
    url = accept_order(planning_app)

    lines = client.get(url).json()["lines"]

    assert [line["productImageUrl"] for line in lines] == [
        f"/api/v1/products/{product_id}/image?v={'c' * 32}.png",
        None,
    ]


def test_no_images_means_an_empty_map(application) -> None:
    client, *_ = application
    request_id, _ = create_request(application)

    assert client.get(f"/api/v1/requests/{request_id}").json()["productImages"] == {}
