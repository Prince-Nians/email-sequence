# DECISIONS

Architecture and product decisions, newest last. Each has status, rationale, and what would change it.

## D-001 Modular monolith in a pnpm monorepo — Accepted
`apps/web` (Next.js), `apps/api` (NestJS, also hosts workers via a separate entrypoint), `packages/shared` (zod schemas, types, condition/filter DSL). One deployable backend image, two process roles (`api`, `worker`). No microservices.

## D-002 Postgres-backed durable queue instead of Redis/BullMQ (deviation) — Accepted
The brief prefers Redis + BullMQ. The dev machine has no Docker and no Redis, and, more importantly, the workflow engine's correctness depends on *transactional* coupling between state changes and scheduled work (outbox pattern). A `scheduled_actions` table claimed with `SELECT … FOR UPDATE SKIP LOCKED` gives:
- exactly-once *claim* semantics inside the same transaction as the state transition,
- durability with no second store to keep consistent,
- trivial recovery (lease expiry) and observability (plain SQL).
Trade-off: lower raw throughput than Redis (fine up to low millions of actions/day; mailbox send limits are the real bottleneck). The queue sits behind a `JobQueue` interface, so BullMQ can be added later for high-volume, non-transactional work (enrichment fan-out, webhooks delivery) without touching the engine. Revisit when sustained claim latency > 250 ms p95 or >50 workers.

## D-003 Prisma 6 as ORM + migrations — Accepted
Mature migrations, typed client. Raw SQL is used where needed (`SKIP LOCKED`, partial unique indexes, RLS). Pinned to v6.

## D-004 Tenant isolation: app-level scoping + Postgres RLS as backstop — Accepted
Every tenant table has `workspace_id NOT NULL`. All repository access goes through a workspace-scoped context. RLS policies (phase 2 hardening) enforce `workspace_id = current_setting('app.workspace_id')` so a missed `where` cannot leak data.

## D-005 Auth: server-side sessions in httpOnly cookies — Accepted
Opaque session id (hashed in DB), `httpOnly; Secure; SameSite=Lax`, CSRF via double-submit header for mutating requests. No JWTs in localStorage. Passwords hashed with argon2id. OAuth (Google/Microsoft) added with the mailbox milestone.

## D-006 Workflow graph model: versioned immutable graph JSON + normalized node/edge tables — Accepted
Editor saves a *draft* graph (JSON). Publishing validates and freezes it into an immutable `workflow_versions` row (graph JSON is the executable artifact; nodes/edges are derived for analytics). Executions pin to a version. Changing a workflow never mutates running executions; users choose "new enrolments only" (default) or an explicit migrate action (later).

## D-007 Product language: "Campaign" = a workflow + audience + settings — Accepted
Per brief, campaign and sequence are one concept. Sequence builder lives *inside* a campaign (tab "Sequence"), not as a separate top-level nav item.

## D-008 Builder UI: React Flow with a vertical, auto-laid-out "steps" presentation — Accepted
Screenshots (Apollo) show a simple vertical step list; the brief demands a node graph. We render a vertical auto-layout by default (non-technical friendly, add-step "+" between steps, branch lanes for if/else) on React Flow, with free canvas mode later.

## D-009 Open tracking is opt-in and labelled "estimated" — Accepted
Apple MPP / image proxies make opens unreliable. Metrics carry a provenance tag: `provider_confirmed | tracked | estimated`.

## D-010 Mailbox/provider integrations ship behind adapters, mock adapter labelled — Accepted
Real Gmail/Microsoft OAuth need client credentials we do not have. A `MockMailProvider` (dev only, clearly labelled in UI and API) lets the engine be tested end-to-end. Nothing is reported as "working" until verified with real credentials.

## D-011 Warm-up: scoped to legitimate, rate-limited, opt-in mechanisms — Accepted
No reputation manipulation or filter evasion. Phase 4+; architecture reserves a `WarmupProvider` interface only.

## D-012 Sign-up reveals whether an email is taken — Accepted
`POST /auth/register` returns 409 for an existing email. Hiding it would force "check your email" for everyone and hurt onboarding. Login, forgot-password and invitation preview stay uniform. Mitigations: per-IP rate limit on register; revisit if account-enumeration becomes a concern.

## D-013 Same-origin API through a Next.js route handler — Accepted (revised after security review)
The browser only talks to the web app; `app/api/[...path]/route.ts` forwards to the API. Cookies stay first-party (no CORS). It replaced a `next.config` rewrite because the review found the rewrite forwards client headers unchanged and adds no client IP, which broke rate limiting (one shared bucket, or a bucket the attacker chooses via `X-Forwarded-For`). Now the handler is the only thing allowed to state the client IP: it sends `x-nm-client-ip` plus `x-nm-proxy-secret`; the API believes the IP only when the secret matches (constant-time), otherwise it uses the socket address. Forwarded headers are never trusted on their own and there is no `trust proxy`. `TRUSTED_PROXY_HOPS` says how many proxies sit in front of the web app (0 = none, forwarded headers ignored). The API binds to `127.0.0.1` by default and `PROXY_SECRET` is mandatory in production.

## D-014 Mail transport — Accepted (dev only)
There is no real mail provider yet. `DevMailer` logs and keeps messages in memory; `GET /dev/outbox` exposes them; production boot refuses `MAIL_TRANSPORT=dev`. A real transport is required before any non-development deployment.

## D-015 CSV import is parsed in the browser and sent as small mapped batches — Accepted
The browser parses the file (papaparse), applies the column mapping, and posts batches of up to 500 already-mapped rows. This keeps large uploads out of a single request (serverless body limits), gives live progress and resume, and means the API only ever sees validated, bounded JSON. Batches carry an index and are applied in order, so a retry after a network failure cannot double-count. Trade-off: parsing cost is on the user's machine (fine to 100,000 rows; the cap is 100,000 and 25 MB) and the API cannot re-parse the original file later. Revisit if imports need to run unattended (then upload the file to object storage and parse in a worker).

## D-016 One filter language, two evaluators, kept equal by tests — Accepted
Filters, segments and (later) workflow conditions are the same JSON DSL in `packages/shared`. The API compiles it to parameterized SQL for lists, counts, bulk actions and exports; the in-memory evaluator runs it against one lead for the workflow engine. A parity suite runs generated conditions through both and fails on any difference, including null handling under NOT. Custom fields carry a type (text, number, date, yes/no) that decides which operators are allowed and how values compare. Import creates number and yes/no fields only when every filled cell fits (leading-zero values such as ZIP codes stay text).

## D-017 Soft delete with restore-on-re-add; names unique ignoring case — Accepted
Deleting a lead keeps the row (history, ids) and the unique `(workspace_id, email)` stays across deleted rows; adding the same email again restores it instead of creating a second row. Lists and segments cannot share a name that differs only by case, matching how tags already behave. Enforced in the service (a database expression index would not be representable in Prisma without drift); a race between two simultaneous creates could still produce two names differing only by case, which is harmless.

## Open questions (need owner input — defaults chosen, documented)
| # | Question | Default assumed |
|---|---|---|
| Q1 | Warm-up: third-party network, own pool, or defer? | Defer; interface only |
| Q2 | Billing provider & plan limits | Stripe; limits centralised in `entitlements`, values TBD |
| Q3 | Unsubscribe scope | Workspace-wide, permanent until re-consent |
| Q4 | Re-enrolment of a lead into the same campaign | Blocked by default, setting per campaign |
| Q5 | LinkedIn | Manual tasks only (human-in-the-loop); no automation |
| Q6 | Hosting | Container-based (Fly/Render/AWS); undecided |
