# ARCHITECTURE

## 1. Product in one paragraph
A multi-tenant multichannel sales-engagement SaaS (Reply.io / Instantly / Apollo / Zapmail inspired). Users connect mailboxes, import leads, build visual sequences (email, LinkedIn tasks, WhatsApp, SMS, conditions, delays), and a durable backend engine executes each lead's journey reliably, honouring suppression, replies and send windows. The **workflow execution engine is the core**; everything else feeds or observes it.

## 2. Stack
| Layer | Choice | Notes |
|---|---|---|
| Web | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Radix primitives (shadcn-style components, owned in repo), TanStack Query, react-hook-form + zod, @xyflow/react (builder), Recharts | |
| API | NestJS 11 on Node 20, REST `/api/v1`, zod validation (shared with web) | |
| DB | PostgreSQL 16, Prisma 6 migrations + raw SQL where needed | |
| Queue | Postgres `scheduled_actions` + `SKIP LOCKED` workers (see D-002) behind `JobQueue` interface | Redis only if/when needed |
| Auth | Server sessions in httpOnly cookies, argon2id, CSRF header | |
| Observability | pino structured logs, request ids, Sentry hook (DSN optional) | |
| Tooling | pnpm workspaces, ESLint, Prettier, Vitest/Jest, Playwright, GitHub Actions | |

## 3. Repository layout
```
niansmail/
  apps/
    api/            NestJS: HTTP API + worker entrypoint (src/main.ts, src/worker.ts)
      prisma/       schema.prisma, migrations/
      src/
        common/     config, logging, errors, tenancy, guards
        modules/    auth, users, workspaces, permissions, leads, segments, campaigns,
                    workflows, engine, mailboxes, sending, conversations, deliverability,
                    suppression, integrations, webhooks, analytics, notifications,
                    billing, audit
    web/            Next.js app (src/app, src/components/ui, src/features/*)
  packages/
    shared/         zod schemas, DTO types, condition DSL, filter DSL, enums
  docs/             briefs, references
  *.md              PRD, ARCHITECTURE, DATABASE_SCHEMA, ...
```
Module rule: modules depend only on `common`, `shared`, and the **public service** of lower-level modules. Allowed direction (top depends on bottom):
```
campaigns ─► engine ─► (sending, suppression, leads, workflows)
sending ─► (mailboxes, suppression, deliverability)
webhooks ─► engine (via events only)
analytics, notifications, audit: read-only consumers of the `events` stream
```
Cross-module communication for side effects goes through the `events` table (outbox), not direct calls, which also prevents cycles.

## 4. Runtime topology
```
Browser ─► Next.js (SSR/UI) ─► NestJS API ─► Postgres
                                   ▲             ▲
        Provider webhooks ─────────┘             │
                                   Worker(s) ────┘  (claim scheduled_actions, run engine, send via adapters)
```
`api` and `worker` are the same codebase, different entrypoints; scale independently.

## 5. Tenancy & authorization
- User ↔ Workspace many-to-many through `workspace_members(role)`.
- Active workspace is derived from the session + `X-Workspace-Id` header, then **verified against membership on every request** (guard). Client-supplied ids are never trusted.
- Roles: `owner, admin, member, viewer`; permissions are a static matrix in `shared` (`workspace:manage`, `campaign:write`, `lead:export`, …) checked by a `@RequirePermission()` guard.
- Repositories take a `TenantContext`; RLS added as backstop (D-004).

## 6. API conventions
- `/api/v1/...`, JSON. Success: `{ data, meta? }`. Error: `{ error: { code, message, details?, requestId } }`.
- Cursor pagination `?limit&cursor`, sorting `?sort=field:dir`, filters as JSON DSL validated server-side with depth/size limits.
- Idempotency: `Idempotency-Key` header on enrollment/send/billing POSTs, stored in `idempotency_keys`.
- Rate limiting via Nest throttler (per IP + per session), stricter on auth.

## 7. Eventing
`events` is an append-only outbox: `(id, workspace_id, type, aggregate, aggregate_id, payload, occurred_at, dedupe_key UNIQUE)`. Producers write events in the same transaction as the state change. A dispatcher worker fans events out to engine triggers (reply → stop), analytics rollups, notifications. `dedupe_key` makes webhook redelivery harmless.

## 8. Channel / provider adapters
```ts
interface ChannelAdapter { channel; capabilities(); send(msg, ctx): SendResult; verifyWebhook(req); normalize(evt): DomainEvent[] }
interface MailProvider extends ChannelAdapter { connect(); refresh(); fetchReplies(); testConnection() }
```
Adapters: `GmailProvider`, `MicrosoftProvider`, `SmtpImapProvider`, `MockMailProvider` (dev, labelled), later `TwilioSms`, `WhatsAppCloud`, `LinkedInTaskChannel` (manual tasks). Engine only knows `ChannelAdapter` + capability flags.

## 9. Security highlights (see SECURITY.md)
Encrypted credentials (AES-256-GCM, key from env/KMS, per-record IV), no secrets to the browser, webhook signature verification, audit log, suppression checked **at send time**.

## 10. Milestone ordering (and why)
Foundation → Auth/Workspace/Shell/Dashboard → Leads → Mailboxes → **Workflow engine (proved by tests before UI on top)** → Campaigns/Builder/Sending → Multichannel → Analytics → Billing. The brief's Phase 2 UI work and Phase 5 engine are kept in order, except the engine's pure core (graph validation, condition evaluator, scheduler time math) is built early as a dependency-free package-level library because it is test-first and unblocks the builder UI.
