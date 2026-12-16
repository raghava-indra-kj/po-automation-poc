"""Single-port hosting keeps SPA navigation, static downloads and API errors distinct."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from po_automation.app import create_app
from po_automation.config import Settings


@pytest.fixture
def frontend(tmp_path: Path) -> Path:
    (tmp_path / "index.html").write_text("<html><body>PO frontend</body></html>", encoding="utf-8")
    for name, content in {
        "assets/app.js": b"console.log('loaded');",
        "locales/en/common.json": b'{"app":"PO"}',
        "pdfjs/wasm/test.wasm": b"\x00asm",
        "demo/orders.zip": b"PK\x03\x04demo",
    }.items():
        target = tmp_path / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)
    return tmp_path


@pytest.fixture
def client(frontend: Path):
    with TestClient(create_app(Settings(database_url=None, frontend_dist=frontend))) as client:
        yield client


@pytest.mark.parametrize(
    "path",
    [
        "/",
        "/requests",
        "/requests/REQ-7K9M2X8P4Q6D",
        "/purchase-orders",
        "/purchase-orders/3",
        "/products",
        "/customers",
        "/processing-issues",
        "/order-request",
    ],
)
def test_frontend_navigation_and_refresh(client, path: str) -> None:
    response = client.get(path, headers={"Accept": "text/html"})
    assert response.status_code == 200
    assert "PO frontend" in response.text
    assert response.headers["content-type"].startswith("text/html")
    assert response.headers["x-request-id"]
    assert client.head(path, headers={"Accept": "text/html"}).content == b""


@pytest.mark.parametrize(
    "path", ["/requests", "/purchase-orders", "/products", "/customers", "/processing-issues", "/order-request"]
)
@pytest.mark.parametrize("trailing_slash", [False, True])
def test_page_refresh_behind_proxy_does_not_redirect_to_internal_host(client, path, trailing_slash):
    url = path + ("/" if trailing_slash else "")
    headers = {"Host": "localhost:5003", "Accept": "text/html"}
    for method in ("GET", "HEAD"):
        response = client.request(method, url, headers=headers, follow_redirects=False)
        assert response.status_code == 200
        assert "location" not in response.headers
        if method == "GET":
            assert "PO frontend" in response.text
        else:
            assert response.content == b""


@pytest.mark.parametrize(
    "path", ["/assets/app.js", "/locales/en/common.json", "/pdfjs/wasm/test.wasm", "/demo/orders.zip"]
)
def test_static_assets_and_downloads(client, frontend: Path, path: str) -> None:
    response = client.get(path)
    assert response.status_code == 200
    assert response.content == (frontend / path.lstrip("/")).read_bytes()
    assert not response.headers["content-type"].startswith("text/html")
    cached = client.get(path, headers={"If-None-Match": response.headers["etag"]})
    assert cached.status_code == 304


def test_download_range_request(client) -> None:
    response = client.get("/demo/orders.zip", headers={"Range": "bytes=0-3"})
    assert response.status_code == 206
    assert response.content == b"PK\x03\x04"


@pytest.mark.parametrize(
    "path",
    [
        "/api",
        "/api/v1/nonexistent",
        "/api/v2/requests",
        "/assets/missing.js",
        "/demo/missing.zip",
        "/locales/missing.json",
        "/pdfjs/missing.wasm",
        "/.env",
    ],
)
def test_unknown_api_and_assets_do_not_become_spa_html(client, path: str) -> None:
    response = client.get(path, headers={"Accept": "text/html"})
    assert response.status_code == 404
    assert response.headers["content-type"] == "application/problem+json"
    assert response.json()["code"] == "common.not_found"


def test_api_routes_docs_and_service_errors_take_precedence(client) -> None:
    assert client.get("/health").json() == {"status": "ok"}
    assert client.post("/health").status_code == 405
    assert client.get("/openapi.json").json()["info"]["title"] == "PO Automation"
    assert client.get("/docs").status_code == 200
    invalid = client.get("/api/v1/purchase-orders/not-an-integer", headers={"Accept": "text/html"})
    assert invalid.status_code == 503  # Unconfigured database dependency remains an API failure.
    assert invalid.headers["content-type"] == "application/problem+json"


def test_frontend_remains_optional_and_bad_build_fails_clearly(tmp_path: Path) -> None:
    with TestClient(create_app(Settings(database_url=None))) as client:
        assert client.get("/").status_code == 404
    with pytest.raises(RuntimeError, match="missing index.html"):
        create_app(Settings(database_url=None, frontend_dist=tmp_path))
