# WORKFLOW_ENGINE

Status: **design finalized; implementation = Milestone M5** (pure core earlier, see DEVELOPMENT_PLAN).

## 1. Concepts
- **Workflow** → many immutable **versions**. Published version = `graph` JSON `{ nodes[], edges[] }`.
- **Enrollment/Execution** (`workflow_executions`): one row per (campaign, lead). Pinned to a version. Holds `status`, `current_node_id`, `context` (JSON), `version_lock` (int, optimistic concurrency).
- **Step log** (`workflow_execution_steps`): append-only record of each node run (`started_at, finished_at, outcome, branch_taken, error, idempotency_key`).
- **Scheduled action** (`scheduled_actions`): durable "do X for execution E at time T" row. The only thing workers poll.
- **Event** (`events`): outbox/inbox of domain facts (reply, bounce, unsubscribe, click, open, webhook).

## 2. Execution state machine
```
            enroll
  (none) ──────────► ACTIVE ◄──────── resume ──────── PAUSED
                       │  ▲                               ▲
          node waits   │  │ action due                    │ pause
                       ▼  │                               │
                     WAITING ──────────────────────────────┘
ACTIVE|WAITING ─► COMPLETED   (reached End / no outgoing edge)
ACTIVE|WAITING ─► STOPPED     (stop-on-reply/bounce/unsub, Stop node, manual)  [reason recorded]
ACTIVE|WAITING ─► CANCELLED   (campaign cancelled / lead removed)
ACTIVE ─► FAILED              (retries exhausted; node-level failure policy = fail)
FAILED ─► ACTIVE              (manual retry from failed node)
```
Terminal: COMPLETED, STOPPED, CANCELLED. Transitions are validated by one pure function `transition(state, event)`; DB `CHECK` constraints reject impossible combinations (e.g. `current_node_id` null while ACTIVE).

## 3. Tick algorithm (worker)
1. `BEGIN; SELECT … FROM scheduled_actions WHERE status='PENDING' AND run_at<=now() ORDER BY run_at LIMIT n FOR UPDATE SKIP LOCKED;` mark `CLAIMED, lease_until=now()+lease`; `COMMIT`.
2. For each claim: `BEGIN`; load execution `FOR UPDATE`; verify `execution.version_lock` and that the action is still the *current* expected action (`action.execution_node_seq == execution.node_seq`) — otherwise mark action `SUPERSEDED` (handles pause/cancel/branch-change races).
3. **Gate checks (every send, not only at enrolment):** execution status ACTIVE; campaign ACTIVE; lead not suppressed/unsubscribed/bounced; channel consent present; mailbox healthy & within daily cap and send window. A failed gate yields: *stop* (suppression), *reschedule* (window/cap), or *fail* (config) — never a send.
4. Run node handler (registry lookup `handlers[node.type]`). Handler returns `{ outcome, nextEdge?, scheduleAt?, effects[] }`.
5. Persist in the same transaction: step log row, execution update (`node_seq++`, `current_node_id`), next `scheduled_action` (if any), outbox events. `COMMIT`.
6. External side effect (sending) uses the **send-intent pattern**: insert `email_messages(status=QUEUED, idempotency_key=exec:node:seq)` inside the tx (UNIQUE key blocks duplicates); a send worker claims it, calls provider with that key as Message-ID/dedupe, then records `SENT/FAILED`. Provider timeouts → state `UNKNOWN` and reconciled via sent-folder/provider lookup before any retry; **never blind-retry a send**.

## 4. Event-driven transitions
Event consumer reads `events` by cursor:
- `reply.received`, `bounce.hard`, `unsubscribe`, `complaint` → for the lead's active executions: lock, transition to STOPPED (per campaign stop rules), mark pending actions `CANCELLED`. A queued send that is already claimed re-runs the gate check (step 3) and aborts. Suppression is also written (workspace-level) in the same transaction as the bounce/unsub event.
- `email.clicked/opened` → recorded; **condition nodes with a "wait for event" mode** hold a `scheduled_action` of type `TIMEOUT` plus an `event_subscription`; whichever fires first wins (UNIQUE `(execution, node_seq)` consumption guard).
- Out-of-order/duplicate events: `dedupe_key` UNIQUE; handlers are idempotent and compare `occurred_at` vs execution progress.

## 5. Conditions & filters
One DSL in `packages/shared`: `Group{ op: AND|OR|NOT, children }` / `Rule{ field, operator, value }`. Operators per brief (equals … not in list). Two evaluators with identical test vectors: in-memory (engine, per lead) and SQL compiler (lead list/segments) — field whitelist, max depth 5, max 50 rules, parametrized only. Backend is authoritative; frontend only edits JSON.

## 6. Time & scheduling
All times stored UTC; the execution's timezone = campaign timezone (override per lead optional). `nextSendTime(from, delay, window, tz)` is a pure function: adds wall-clock-aware delay (days/business days computed in local tz, so DST does not shift "9:00 local"), then clamps to allowed days/hours, skipping weekends/holidays. Spring-forward gaps move to next valid instant; fall-back ambiguity picks the first occurrence. Randomized jitter is bounded within the configured window (for natural pacing, not detection evasion). Uses `Temporal`-style math via `luxon`.

## 7. Failure handling
- Handler throws → classify: `RETRYABLE` (network/429/5xx) exponential backoff with jitter, `max_attempts` per node (default 5); `PERMANENT` (4xx, invalid) → FAILED with error code; **no silent swallow** — failure creates a notification + audit entry.
- Worker crash: claims have leases; reaper requeues `CLAIMED` rows with expired lease. Because step 5 is one transaction and sends are intent-keyed, re-run is safe.
- Timeouts: per-handler deadline; stuck `RUNNING` steps reaped.
- Backpressure: per-mailbox and per-workspace concurrency caps in claim query (`LIMIT` per mailbox via window function), provider 429 → mailbox `cooldown_until`.

## 8. Pause / resume / cancel / publish-change
- Campaign pause: set campaign `PAUSED`; gate check blocks sends; actions are *not deleted*, they are re-queued at resume time (`run_at=max(run_at, now)` respecting windows) so no burst: resume spreads via per-mailbox caps.
- Cancel: all non-terminal executions → CANCELLED, actions → CANCELLED, one transaction (batched by id ranges for large sets).
- Editing after enrolment: draft changes don't affect executions; publishing creates version N+1 used for *new* enrolments. Optional "apply to existing" migrates executions whose `current_node_id` still exists in the new graph.

## 9. Node type registry (extensible)
`NodeDefinition { type, category, configSchema (zod), validate(graph, node), handler, outputs[] }`. Adding a node = new file + registry entry; engine, validator and builder palette read the registry.
MVP handlers: `start, send_email, wait, wait_until_time, condition, ab_split(later), add_tag, remove_tag, update_field, assign_owner, webhook, notify, manual_task, stop, end`. Channel nodes (`linkedin_task, whatsapp, sms`) register when their adapter + consent model ship. Move-to-campaign enforces duplicate prevention.

## 10. Validation before publish
Exactly one start; all nodes reachable; no cycles (DAG; loops disallowed in v1); every condition has all declared outputs wired; no dead ends except End/Stop; email nodes have subject/body, valid variables with fallbacks, a mailbox pool; channel nodes require connected integration; unsubscribe link present in email body.

## 11. Test plan (must pass before building campaigns on top)
Pure: transition table, condition vectors, scheduler incl. DST/weekend/business days, graph validator.
DB integration: concurrent claim by N workers (no double-claim), duplicate enrol, reply while action queued, unsub while send claimed, pause during tick, crash after claim (lease reaper), retry with idempotency key (single message), version pinning, out-of-order events, large fan-out enrol.

## 12. Observability
Per-step log, `GET /executions/:id/timeline`, metrics: queue lag, claim latency, failures by code, per-node counts for builder overlays.
