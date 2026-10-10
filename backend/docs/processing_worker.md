---
title: "Processing Worker — Queue Contract and Failure Recovery"
category: "Backend Development"
---

# Processing Worker — Step 2

## Workflow and ownership

- Gmail discovery is represented by `gmail_sync_runs` and will be implemented in Step 8.
- The worker supports `FETCH_MESSAGE`, `DOWNLOAD`, `IDENTIFY`, and `EXTRACT` jobs.
- Manual uploads create a `source_documents` row first; the Step 3 handler enqueues `IDENTIFY` in the same transaction.
- Gmail attachment ingestion creates/downloads `source_documents` and enqueues subsequent stages as each predecessor completes.
- The real handler for each stage must be explicitly registered before the worker starts. No handlers are installed in Step 2, so nothing is falsely marked complete.
- All job/attempt state is stored in the existing `processing_jobs` / `processing_attempts` MySQL tables.

## Transaction boundaries

1. The producer calls `service.enqueue_in_session(session, stage, source_document_id=...)` in its business transaction. Duplicate (subject, stage) jobs are idempotent.
2. The worker calls `service.claim_due(registered_stages)`, claiming a due row using MySQL `SELECT ... FOR UPDATE SKIP LOCKED`. This commits `RUNNING`, increments `attempt_count`, assigns a lease, and creates a `RUNNING` attempt.
3. The handler's `execute(lease)` performs I/O and returns `StageResult`. **No MySQL transaction is held while external AI or Gmail requests execute.**
4. On success, `service.complete_success(lease, result, commit_success=handler.commit_success)` applies business changes and enqueues the next stage, when necessary, in the **same transaction** as finalizing the job and attempt.
5. On failure, `service.complete_failure(lease, failure)` records sanitized error code/message, HTTP status and optional provider metadata. Retryable failures use `RETRY_WAIT`, otherwise `FAILED`.

Example registration (for a later step):

```python
from po_automation.features.processing import StageHandler, StageResult


def identify_document(lease):
    # The future classification handler will do real I/O here.
    # Do not return a fabricated success from an unimplemented handler.
    raise NotImplementedError


def save_identification(session, lease, result: StageResult):
    # Future implementation writes the PO/NOT_PO result and, for PO,
    # creates a Request and queues EXTRACT in this same transaction.
    raise NotImplementedError


app.state.processing_worker.register(
    "IDENTIFY", StageHandler(execute=identify_document, commit_success=save_identification)
)
```

Only register a stage after implementing both its real external work and its database success transition. The example above is explanatory and is not registered in the running application.

## Retry and recovery

| Condition | Behavior |
|---|---|
| Transient error | Retry after 30 seconds, then 2 minutes |
| Non-retryable error | Mark job `FAILED`, preserve attempt |
| Third unsuccessful automatic attempt | Mark job `FAILED` |
| Operator explicitly retries `FAILED` | Set `PENDING`, grant up to three more attempts |
| Worker crashes mid-execution | Lease expires, previous attempt recorded as `processing.lease_expired`, retry if within budget |
| Old worker reports success after its lease is lost | Discard result without writing business data |
| Success callback fails | Roll back callback and success; record retryable `processing.commit_failed` if persistence is available |
| Unregistered stage | Leave `PENDING`; never report fabricated success |

The `attempt_number` serves as a fencing token alongside `lease_expires_at` and `RUNNING`. It prevents an expired, restarted, or late worker from finalizing the wrong execution. For external calls, choose a timeout shorter than `APP_PROCESSING_LEASE_SECONDS` (300 seconds by default).

A retry of an external operation can cause a repeated remote invocation if the outcome was unknown. Future integrations must make their **database writes idempotent**, use the stable job identity where supported, and avoid non-idempotent external side effects.

## Safe error storage

`ProcessingFailure` must receive a short, deliberate description. Never pass raw vendor exception text, API response bodies, document contents, email bodies, OAuth credentials, full prompts, or raw AI results into persistent error fields.

Attempts preserve `error_code`, `error_message`, `http_status`, `is_retryable`, `provider`, `model`, `provider_request_id`, `duration_ms`, and timestamps. `StageResult.payload` is ephemeral and is **not** persisted in `processing_attempts`.

## Database/testing notes

- All timestamps are naive UTC `DATETIME(6)` values in MySQL; the API serializes UTC timestamps with `Z`.
- MySQL enqueuing uses `INSERT ... ON DUPLICATE KEY UPDATE` plus a locking read to handle concurrent same-stage inserts without resetting attempts.
- `processing_jobs` have two nullable subject columns. Exactly one is populated, determined by stage; existing database CHECK and UNIQUE constraints are preserved.
- SQLite in-memory/file behavioral tests cannot establish MySQL `SKIP LOCKED` isolation guarantees. Test MySQL concurrency in a disposable database before production use.
- No new schema migrations are necessary for Step 2.
