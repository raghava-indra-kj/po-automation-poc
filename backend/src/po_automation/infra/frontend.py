"""Serve the Vite build without treating unknown API or asset paths as SPA routes."""

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse


def register_frontend(app: FastAPI, directory: Path) -> None:
    """Use FastAPI's low-priority frontend routes, retaining normal API precedence."""
    if not (directory / "index.html").is_file():
        raise RuntimeError("Frontend build is missing index.html. Run the root start.ps1 command.")

    # Assets and the root index are served directly. Unknown /api, asset and download
    # paths must remain 404s, including requests from a browser accepting text/html.
    app.frontend("/", directory=directory, fallback=None)

    # Only client-side page namespaces get the SPA fallback on refresh/deep links.
    async def frontend_index() -> FileResponse:
        return FileResponse(directory / "index.html", media_type="text/html")

    for path in ("/requests", "/purchase-orders", "/products", "/customers", "/processing-issues", "/order-request"):
        # Serve mount roots directly to avoid an absolute trailing-slash redirect
        # exposing the internal proxy host when a browser refreshes a page.
        app.add_api_route(path, frontend_index, methods=["GET", "HEAD"], include_in_schema=False)
        app.add_api_route(f"{path}/", frontend_index, methods=["GET", "HEAD"], include_in_schema=False)
        app.frontend(path, directory=directory, fallback="index.html")
