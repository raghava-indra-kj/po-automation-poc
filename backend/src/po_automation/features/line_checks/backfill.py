"""One-off check of requests already waiting for review when line checks were introduced.

Run from the backend directory:
    uv run python -m po_automation.features.line_checks.backfill
Accepted and rejected requests are left untouched. Running it again simply re-checks pending requests.
"""

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from ...config import load_settings
from ...infra.database.models.orders import PORequest
from ...infra.database.session import Database
from ..processing.service import utc_database_now
from .service import refresh_line_checks


def check_pending_requests(factory: sessionmaker[Session]) -> int:
    """Re-check every PENDING_REVIEW request, one short transaction per request."""
    with factory() as session:
        request_ids = session.scalars(
            select(PORequest.id).where(PORequest.status == "PENDING_REVIEW").order_by(PORequest.id)
        ).all()
    checked = 0
    for request_id in request_ids:
        with factory.begin() as session:
            # A reviewer may have accepted or rejected the request since the list was read.
            request = session.scalar(select(PORequest).where(PORequest.id == request_id).with_for_update())
            if request is None or request.status != "PENDING_REVIEW":
                continue
            refresh_line_checks(session, request.id, now=utc_database_now())
            checked += 1
    return checked


def main() -> None:
    settings = load_settings()
    if settings.database_url is None:
        raise SystemExit("APP_DATABASE_URL is required.")
    database = Database(settings.database_url)
    try:
        checked = check_pending_requests(database.session_factory)
    finally:
        database.dispose()
    print(f"Checked {checked} pending request(s).")


if __name__ == "__main__":
    main()
