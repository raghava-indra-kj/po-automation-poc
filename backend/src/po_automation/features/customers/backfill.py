"""One-off customer and address matching for requests already waiting for review.

Run from the backend directory:
    uv run python -m po_automation.features.customers.backfill
Only missing links are filled in; existing links are kept. Running it again is safe.
"""

from ...config import load_settings
from ...infra.database.session import Database
from .matching import link_pending_requests


def main() -> None:
    settings = load_settings()
    if settings.database_url is None:
        raise SystemExit("APP_DATABASE_URL is required.")
    database = Database(settings.database_url)
    try:
        with database.session_factory.begin() as session:
            linked = link_pending_requests(session)
    finally:
        database.dispose()
    print(f"Linked {linked} pending request(s).")


if __name__ == "__main__":
    main()
