# TESTING

| Level | Tool | Scope | Command |
|---|---|---|---|
| Unit (shared) | Vitest | condition/filter DSL, permissions, scheduling math, state transitions | `pnpm --filter @niansmail/shared test` |
| Unit/integration (api) | Vitest (+ real Postgres test DB `niansmail_test`) | services, tenancy isolation, engine concurrency, webhooks | `pnpm --filter @niansmail/api test` |
| Web | Vitest + Testing Library | components, forms | `pnpm --filter @niansmail/web test` |
| E2E | Playwright | 16 journeys from the brief | `pnpm e2e` (from M2) |
| Static | tsc, ESLint, Prettier | all | `pnpm typecheck && pnpm lint` |

Rules: engine tests (WORKFLOW_ENGINE §11) are a gate for M6. Every bug gets a regression test. Cross-workspace access tests for every new tenant resource. DB tests run against a real Postgres (no mocks for SKIP LOCKED/constraints); each suite uses an isolated schema or truncates tables. CI (`.github/workflows/ci.yml`) runs install → typecheck → lint → test → build with a Postgres service.

Performance: `PERF=1 pnpm --filter @niansmail/api exec vitest run src/modules/leads/leads.perf.test.ts` seeds 100,000 leads in the test database and prints median and worst timings for list, search, filter, sort, deep keyset page and bulk update. It is opt-in because it takes ~10 s and writes a lot of rows.

Filter parity: `filter-compiler.test.ts` runs generated leaf conditions and nested AND/OR/NOT trees (including null handling) through the SQL compiler and through the shared in-memory evaluator and requires identical results, so the filter builder, segments and (later) workflow conditions cannot drift apart.

Mail servers in tests: `apps/api/src/test/mail-servers.ts` starts a real SMTP server (nodemailer's `smtp-server`, with its bundled self-signed localhost certificate) and a minimal IMAP server over TLS on loopback ports, so mailbox tests talk to real protocols instead of mocks. The tests run with `MAIL_DEV_RELAXED=1` (set in the harness) and switch the API to production rules per test to check that internal addresses and non-mail ports are refused. `pnpm --filter @niansmail/api dev:mailservers` (after a build) runs the same servers on fixed ports for trying the Mailboxes screen by hand; it prints the fake address and password to use. It also serves a test inbox page at http://127.0.0.1:2580 listing every message the app sent through it, so test emails can be read. Tests read the received messages back from the fake SMTP server instead (`parseMessage` in `mail-servers.ts`). Hostile-server tests use raw TCP and TLS servers (a megabyte reply with no line end, a server that sends one byte at a time, an endless IMAP line). None of this proves a real provider works.

Status of what has actually been run is recorded in PROJECT_STATUS.md only.
