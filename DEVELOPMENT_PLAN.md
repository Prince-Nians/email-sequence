# DEVELOPMENT_PLAN

Each milestone is independently verifiable. "Done" = UI + backend + migration + validation + permissions + loading/error states + tests + docs.

| M | Goal | Scope | Depends | DB | APIs | Acceptance |
|---|---|---|---|---|---|---|
| **M1 Foundation** ✅ | Runnable monorepo, design system, shell | pnpm workspace, shared pkg, Nest API (config, logging, health, error format), Prisma + first migration, Next.js shell + design tokens + core UI kit, CI, lint/format, test harness | — | users, sessions, workspaces, members, invitations, tokens, audit_logs | `GET /health` | `pnpm build`, `pnpm test`, `pnpm lint` green; API+web boot; migration applies |
| **M2 Auth & workspaces** ✅ | Register/login/logout, verify, reset, sessions, CSRF, workspace create/switch, invites, roles guard, onboarding wizard, profile, dashboard v0 (real counts) | M1 | notifications, activity, api_keys, idempotency_keys | `/auth/*`, `/me`, `/workspaces/*`, `/invitations/*` | Isolation tests: user A cannot read B's workspace; e2e register→workspace |
| **M3 Leads** ✅ | Lead DB, CSV import/export, filter builder + SQL compiler, segments, tags, custom fields, dedupe/merge, profile timeline | M2 | leads & friends | `/leads`, `/segments`, `/imports` | 100k-lead list query p95 < 300 ms; filter vectors pass |
| **M4 Mailboxes** (done so far: SMTP/IMAP connect, check, pause, remove, and Continue with Google / Microsoft built and tested against local fakes, never against the real providers; schedules, health scores, DNS checks and warm-up remain) | Provider adapters, OAuth (Google/MS), SMTP/IMAP, encrypted creds, status, limits, schedules, health, test connection | M2 | mailboxes* | `/mailboxes/*`, OAuth callbacks | Mock adapter e2e; real OAuth only when credentials supplied |
| **M5 Workflow engine** | Graph model, validation, versions, enrolment, state machine, scheduler, workers, conditions, delays, events, pause/cancel, retries, recovery, audit | M3 (leads), M4 (gate) | workflows*, executions, scheduled_actions, events | internal + `/executions/*` | Full test plan in WORKFLOW_ENGINE §11 green *before* M6 |
| **M6 Campaigns & email** | Campaign CRUD/states, wizard, **sequence builder UI**, templates/composer, assignment, sending, reply/bounce/unsub processing, suppression, inbox | M5 | campaigns*, email_*, suppressions… | `/campaigns/*`, `/templates`, `/inbox`, webhooks | E2E journey 1–15 |
| M7 Multichannel (groundwork done: WhatsApp via MyOperator and SMS via Twilio can be connected per workspace, Twilio checked, MyOperator saved unchecked; no sending, replies, consent or STOP yet) | Adapters: WhatsApp, SMS, LinkedIn tasks, webhooks node | M6 | integrations*, consents | | per-channel tests with sandbox creds |
| M8 Analytics | Dashboard rollups, campaign/mailbox/step analytics, export | M6 | rollup tables | `/analytics/*` | numbers reconcile with raw events |
| M9 Billing & prod | Entitlements, Stripe, usage, deploy, monitoring, backups, security review, load test | all | plans… | `/billing/*` | staged prod checklist |

**Ordering note:** pure engine core (graph validator, condition evaluator, scheduler math, state transition fn) is built test-first during M3 idle slots because it has no dependencies; it is merged under M5.

**M1 file/module list:** root configs; `packages/shared`; `apps/api/src/{main,worker,app.module}.ts`, `common/*`, `modules/health`; `apps/api/prisma/*`; `apps/web/src/{app,components/ui,lib}`; `.github/workflows/ci.yml`; `.env.example`.
