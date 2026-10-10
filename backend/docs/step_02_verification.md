---
title: "Step 2 Verification — Durable Processing"
category: "Backend Development"
---

# Step 2 Verification

## Build environment

- Python 3.13.5 used only for offline checks. Project still targets Python 3.14.x.
- SQLAlchemy 2.0.50 / Alembic 1.18.4 / pytest 9.0.2 available locally.
- MySQL, PyMySQL, Ruff, ty and Python 3.14 are not available in the build container.
- `uv.lock` is preserved from Step 1 and still needs `uv lock` on the developer workstation.

## Verified offline

- Full regression suite (including original Step 1 tests): 32 passed, one MySQL integration test skipped.
- Python syntax/bytecode compilation succeeded.
- MySQL UPDATE compiles with literal `CURRENT_TIMESTAMP(6)` (not a prepared-statement precision argument).
- MySQL `SELECT ... FOR UPDATE SKIP LOCKED` statement compiles.
- 10 mapped tables remain unchanged (no new migration).
- Tests cover enqueue idempotency, attempt details, retry schedule, terminal failures, manual retries, rollback of stage success callbacks, expired leases, persisted restart recovery, worker startup/shutdown and processing API responses.

## Still required on local Windows machine

1. Regenerate `uv.lock` with `uv lock` and install with `uv sync --locked`.
2. Run `uv run ruff check .`, `uv run ruff format --check .`, and `uv run ty check` using the project's Python 3.14 interpreter.
3. Apply `uv run alembic -c alembic.ini upgrade head` to a local disposable MySQL 8 database.
4. Set `TEST_MYSQL_URL` to a **disposable** MySQL test database ending `_test`, then run `uv run pytest -q`.
5. Confirm actual MySQL `SKIP LOCKED` claims with concurrent transactions (SQLite cannot prove row-lock semantics).

Do not claim the MySQL integration tests, Ruff, ty or Python 3.14 checks have passed until run on the workstation.
