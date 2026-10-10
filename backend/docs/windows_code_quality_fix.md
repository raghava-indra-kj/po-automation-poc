---
title: "Windows Code Quality Fix — PO Automation Backend"
category: "Backend Development"
---

# Code Quality Fix

This update addresses the errors in the user's `ty check` output without changing the database schema, migrations, or business API behavior.

## Corrections

- DOCX reader supplies a filesystem-path string to `python-docx`.
- Gmail sync response now constructs its non-null summary explicitly.
- PO extraction warnings match the JSON ORM column annotation.
- Processing query results return the declared list types.
- Context-manager annotations use Generator/AsyncGenerator as supported by modern Python typing.
- Test fixtures use precise SQLAlchemy and sqlite3 connection types and narrow nullable results before accessing properties.
- Schema tests obtain concrete Table objects from SQLAlchemy metadata.

## Local verification

From the backend directory, run:

```powershell
.\scripts\fix_code_quality.ps1
```

This script executes `ruff check --fix`, `ruff format`, Ruff checks, `ty check`, and `pytest -q`, stopping at the first failure.

The generated patch could be regression-tested in the workspace, but Ruff and ty themselves were not available offline in the packaging environment. Do not treat their results as verified until this script completes on Windows.

The existing `env/.env`, database contents, migrations, and document storage are not modified by this patch. If extracting a cumulative archive, retain your current local configuration.
