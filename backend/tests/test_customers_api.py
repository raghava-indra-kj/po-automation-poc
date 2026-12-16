"""Customer master API, matching of PO requests to customers and addresses, and the customer actions."""

from sqlalchemy import select
from test_po_ai_pipeline import sample_po
from test_po_review_api import application as application
from test_po_review_api import assert_problem, create_request

from po_automation.features.customers.matching import link_pending_requests
from po_automation.infra.database.models.orders import PORequest

CUSTOMERS = "/api/v1/customer-master"
# The shared fixture already has "Demo Salons" (delivering to "Peenya"), the sample PO's customer.


def velvet_po(**changes) -> dict:
    data = sample_po()
    data["buyer"] = {"name": "Velvet Roots", "address": "Mumbai", "gstin": None}
    data["shipTo"] = {"name": "Warehouse Two", "address": "Plot 4, Peenya\nBengaluru"}
    data.update(changes)
    return data


def create_customer(client, **body) -> dict:
    response = client.post(CUSTOMERS, json={"name": "Velvet Roots", **body})
    assert response.status_code == 201, response.text
    return response.json()


def details(client, request_id: int) -> dict:
    response = client.get(f"/api/v1/requests/{request_id}")
    assert response.status_code == 200, response.text
    return response.json()


def resolve(client, request_id: int, **body):
    return client.post(f"/api/v1/requests/{request_id}/customer-resolutions", json=body)


def test_customer_crud_with_addresses_and_defaults(application) -> None:
    client, _factory, _app, _ai = application
    created = create_customer(
        client,
        gstin=" 27aabcv1234z1z5 ",
        contactEmail="Orders@Velvet.Example",
        addresses=[
            {"name": "Warehouse Two", "address": "  Plot 4, Peenya  ", "region": "Karnataka"},
            {"address": "HQ"},
        ],
    )
    assert created["gstin"] == "27AABCV1234Z1Z5"
    assert created["contactEmail"] == "orders@velvet.example"
    first, second = created["addresses"]
    assert (first["address"], first["isDefault"], second["isDefault"]) == ("Plot 4, Peenya", True, False)

    # Saving keeps existing address ids, changes the default and removes addresses left out.
    updated = client.put(
        f"{CUSTOMERS}/{created['id']}",
        json={"name": "Velvet Roots Beauty", "addresses": [{**second, "isDefault": True}, {"address": "Depot"}]},
    )
    assert updated.status_code == 200, updated.text
    addresses = updated.json()["addresses"]
    assert addresses[0]["id"] == second["id"] and addresses[0]["isDefault"]
    assert [address["address"] for address in addresses] == ["HQ", "Depot"]
    assert updated.json()["gstin"] is None

    listing = client.get(CUSTOMERS, params={"search": "velvet"}).json()
    assert [(item["name"], item["addressCount"]) for item in listing["items"]] == [("Velvet Roots Beauty", 2)]
    assert client.delete(f"{CUSTOMERS}/{created['id']}").status_code == 204
    assert_problem(client.get(f"{CUSTOMERS}/{created['id']}"), "customers.not_found", 404)


def test_gstin_and_email_are_unique_and_input_is_validated(application) -> None:
    client, _factory, _app, _ai = application
    first = create_customer(client, gstin="27AAA", contactEmail="a@velvet.example")
    assert_problem(client.post(CUSTOMERS, json={"name": "Other", "gstin": "27aaa"}), "customers.duplicate_gstin", 409)
    assert_problem(
        client.post(CUSTOMERS, json={"name": "Other", "contactEmail": "A@velvet.example"}),
        "customers.duplicate_email",
        409,
    )
    for body in (
        {"name": " "},
        {"name": "X", "contactEmail": "not-an-email"},
        {"name": "X", "addresses": [{"address": "A", "isDefault": True}, {"address": "B", "isDefault": True}]},
        {"name": "X", "addresses": [{"address": "  "}]},
    ):
        assert_problem(client.post(CUSTOMERS, json=body), "common.invalid_request", 422)
    other = create_customer(client, name="Other", addresses=[{"address": "X"}])
    assert_problem(
        client.put(f"{CUSTOMERS}/{first['id']}", json={"name": "Velvet", "addresses": other["addresses"]}),
        "customers.unknown_address",
        422,
    )


def test_matching_prefers_gstin_then_sender_email_then_a_unique_name(application) -> None:
    client, factory, _app, _ai = application
    by_gstin = create_customer(client, name="Velvet Roots", gstin="27VELVET")
    create_customer(client, name="Someone Else", contactEmail="buyer@velvet.example")

    data = velvet_po(buyer={"name": "Different Name", "address": None, "gstin": "27velvet"})
    request_id, _ = create_request(application, data=data, link_customer_master=False)
    assert details(client, request_id)["customer"]["id"] == by_gstin["id"]

    # Same name twice: no automatic link.
    create_customer(client, name="  velvet   ROOTS ")
    request_id, _ = create_request(application, data=velvet_po(), link_customer_master=False)
    linked = details(client, request_id)
    assert linked["customer"] is None
    assert linked["customerIssues"] == ["NEW_CUSTOMER"]

    with factory.begin() as session:
        request = session.get(PORequest, request_id)
        request.sender_email = "Buyer@Velvet.Example"
    with factory.begin() as session:
        assert link_pending_requests(session) == 1
    assert details(client, request_id)["customer"]["name"] == "Someone Else"


def test_an_unknown_gstin_is_a_new_customer_even_from_a_known_sender(application) -> None:
    """One person may send every company's orders; a different GSTIN is still a different company."""
    client, factory, _app, _ai = application
    create_customer(client, name="Velvet Roots", gstin="27VELVET", contactEmail="buyer@velvet.example")

    data = velvet_po(buyer={"name": "Velvet Roots", "address": None, "gstin": "27OTHER"})
    request_id, _ = create_request(application, data=data, link_customer_master=False)
    with factory.begin() as session:
        session.get(PORequest, request_id).sender_email = "buyer@velvet.example"
    with factory.begin() as session:
        assert link_pending_requests(session) == 0
    unlinked = details(client, request_id)
    assert unlinked["customer"] is None
    assert unlinked["customerIssues"] == ["NEW_CUSTOMER"]


def test_address_matching_ignores_spacing_and_uses_the_default_without_a_ship_to(application) -> None:
    client, _factory, _app, _ai = application
    create_customer(
        client,
        addresses=[
            {"address": "Main office", "isDefault": True},
            {"name": "WH2", "address": "plot 4,  PEENYA bengaluru"},
        ],
    )
    request_id, _ = create_request(application, data=velvet_po(), link_customer_master=False)
    linked = details(client, request_id)
    assert linked["shipToAddress"]["name"] == "WH2"
    assert linked["customerIssues"] == []

    no_ship_to = velvet_po(shipTo={"name": None, "address": None})
    request_id, _ = create_request(application, data=no_ship_to, link_customer_master=False)
    assert details(client, request_id)["shipToAddress"]["address"] == "Main office"

    unknown = velvet_po(shipTo={"name": "Site", "address": "Somewhere new"})
    request_id, _ = create_request(application, data=unknown, link_customer_master=False)
    assert details(client, request_id)["customerIssues"] == ["NEW_ADDRESS"]


def test_saving_a_customer_links_waiting_requests_and_header_edits_rematch(application) -> None:
    client, _factory, _app, _ai = application
    request_id, _ = create_request(application, data=velvet_po(), link_customer_master=False)
    assert details(client, request_id)["customerIssues"] == ["NEW_CUSTOMER"]

    create_customer(client, addresses=[{"address": "Plot 4, Peenya Bengaluru"}])
    assert details(client, request_id)["customerIssues"] == []

    other_id, _ = create_request(application, data=velvet_po(buyer={"name": "Nobody", "address": None, "gstin": None}))
    assert details(client, other_id)["customer"]["name"] == "Nobody"  # Created by the shared helper.
    saved = client.patch(f"/api/v1/requests/{other_id}", json={"buyer": {"name": "Velvet Roots"}})
    assert saved.json()["customer"]["name"] == "Nobody"  # A link that exists is never replaced.


def test_create_customer_from_po_links_customer_and_address_in_one_step(application) -> None:
    client, _factory, _app, _ai = application
    data = velvet_po(buyer={"name": "Velvet Roots", "address": None, "gstin": "27new"})
    request_id, _ = create_request(application, data=data, link_customer_master=False)
    assert_problem(client.post(f"/api/v1/requests/{request_id}/accept"), "requests.unresolved_issues", 422)

    response = resolve(client, request_id, issue="NEW_CUSTOMER", action="CREATE_CUSTOMER", note=" From PO ")
    assert response.status_code == 200, response.text
    linked = response.json()
    assert linked["customerIssues"] == []
    assert linked["customer"]["gstin"] == "27NEW"
    assert linked["shipToAddress"] == {**linked["shipToAddress"], "name": "Warehouse Two", "isDefault": True}
    entry = linked["resolutions"][-1]
    assert (entry["lineNumber"], entry["issue"], entry["action"], entry["field"]) == (
        None,
        "NEW_CUSTOMER",
        "CREATE_CUSTOMER",
        "customer",
    )
    assert (entry["newValue"], entry["note"]) == ("Velvet Roots", "From PO")

    accepted = client.post(f"/api/v1/requests/{request_id}/accept")
    assert accepted.status_code == 200, accepted.text
    order = client.get(f"/api/v1/purchase-orders/{accepted.json()['purchaseOrderId']}").json()
    assert order["customer"]["name"] == "Velvet Roots"
    assert order["shipToAddress"]["id"] == linked["shipToAddress"]["id"]
    assert order["resolutions"][0]["action"] == "CREATE_CUSTOMER"

    # Customers and addresses in use cannot be deleted or removed.
    customer_id = linked["customer"]["id"]
    assert_problem(client.delete(f"{CUSTOMERS}/{customer_id}"), "customers.in_use", 409)
    assert_problem(
        client.put(f"{CUSTOMERS}/{customer_id}", json={"name": "Velvet Roots", "addresses": []}),
        "customers.address_in_use",
        409,
    )


def test_link_and_add_address_actions(application) -> None:
    client, _factory, _app, _ai = application
    customer = create_customer(client, addresses=[{"address": "HQ"}])
    other = create_customer(client, name="Other", addresses=[{"address": "Elsewhere"}])
    request_id, _ = create_request(
        application,
        data=velvet_po(buyer={"name": "Unknown", "address": None, "gstin": None}),
        link_customer_master=False,
    )

    linked = resolve(client, request_id, issue="NEW_CUSTOMER", action="LINK_CUSTOMER", customerId=customer["id"])
    assert linked.status_code == 200, linked.text
    assert linked.json()["customerIssues"] == ["NEW_ADDRESS"]

    assert_problem(
        resolve(client, request_id, issue="NEW_ADDRESS", action="LINK_ADDRESS", addressId=other["addresses"][0]["id"]),
        "customers.address_not_found",
        404,
    )
    added = resolve(client, request_id, issue="NEW_ADDRESS", action="ADD_ADDRESS").json()
    assert added["customerIssues"] == []
    assert added["shipToAddress"]["address"] == "Plot 4, Peenya\nBengaluru"
    assert added["shipToAddress"]["isDefault"] is False  # The customer already had a default.
    assert [entry["action"] for entry in added["resolutions"]] == ["LINK_CUSTOMER", "ADD_ADDRESS"]
    assert_problem(
        resolve(client, request_id, issue="NEW_ADDRESS", action="ADD_ADDRESS"), "requests.issue_not_present", 409
    )


def test_invalid_customer_resolutions(application) -> None:
    client, factory, _app, _ai = application
    request_id, _ = create_request(application, data=velvet_po(), link_customer_master=False)
    for body in (
        {"issue": "NEW_CUSTOMER", "action": "LINK_ADDRESS", "addressId": 1},
        {"issue": "NEW_CUSTOMER", "action": "LINK_CUSTOMER"},
        {"issue": "NEW_CUSTOMER", "action": "CREATE_CUSTOMER", "customerId": 1},
    ):
        assert_problem(resolve(client, request_id, **body), "common.invalid_request", 422)
    assert_problem(
        resolve(client, request_id, issue="NEW_CUSTOMER", action="LINK_CUSTOMER", customerId=999),
        "customers.not_found",
        404,
    )
    assert_problem(
        resolve(client, request_id, issue="NEW_ADDRESS", action="ADD_ADDRESS"), "requests.issue_not_present", 409
    )
    with factory() as session:
        assert session.scalar(select(PORequest.customer_id).where(PORequest.id == request_id)) is None

    assert client.post(f"/api/v1/requests/{request_id}/reject", json={"reason": "Spam"}).status_code == 200
    assert_problem(
        resolve(client, request_id, issue="NEW_CUSTOMER", action="CREATE_CUSTOMER"), "requests.not_editable", 409
    )
