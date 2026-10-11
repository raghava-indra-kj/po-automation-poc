"""Serve the Vite build without treating unknown API or asset paths as SPA routes."""

from pathlib import Path

from fastapi import FastAPI


def register_frontend(app: FastAPI, directory: Path) -> None:
    """Use FastAPI's low-priority frontend routes, retaining normal API precedence."""
    if not (directory / "index.html").is_file():
        raise RuntimeError("Frontend build is missing index.html. Run the root start.ps1 command.")

    # Assets and the root index are served directly. Unknown /api, asset and download
    # paths must remain 404s, including requests from a browser accepting text/html.
    app.frontend("/", directory=directory, fallback=None)
    # Only client-side page namespaces get the SPA fallback on refresh/deep links.
    for path in ("/requests", "/purchase-orders", "/processing-issues"):
        app.frontend(path, directory=directory, fallback="index.html")
