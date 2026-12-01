# TESTING

| Level | Tool | Scope | Command |
|---|---|---|---|
| Unit (shared) | Vitest | condition/filter DSL, permissions, scheduling math, state transitions | `pnpm --filter @niansmail/shared test` |
| Unit/integration (api) | Vitest (+ real Postgres test DB `niansmail_test`) | services, tenancy isolation, engine concurrency, webhooks | `pnpm --filter @niansmail/api test` |
| Web | Vitest (plain logic only; no component-testing library is installed, so screens are checked by hand in the browser) | the editor's rules: sequence model, settings, trigger, templates, mailbox helpers | `pnpm --filter @niansmail/web test` |
| E2E | Playwright | 16 journeys from the brief | `pnpm e2e` (from M2) |
| Static | tsc, ESLint, Prettier | all | `pnpm typecheck && pnpm lint` |

Rules: engine tests (WORKFLOW_ENGINE §11) are a gate for M6. Every bug gets a regression test. Cross-workspace access tests for every new tenant resource. DB tests run against a real Postgres (no mocks for SKIP LOCKED/constraints); each suite uses an isolated schema or truncates tables. CI (`.github/workflows/ci.yml`) runs install → typecheck → lint → test → build with a Postgres service.

Performance: `PERF=1 pnpm --filter @niansmail/api exec vitest run src/modules/leads/leads.perf.test.ts` seeds 100,000 leads in the test database and prints median and worst timings for list, search, filter, sort, deep keyset page and bulk update. It is opt-in because it takes ~10 s and writes a lot of rows.

Filter parity: `filter-compiler.test.ts` runs generated leaf conditions and nested AND/OR/NOT trees (including null handling) through the SQL compiler and through the shared in-memory evaluator and requires identical results, so the filter builder, segments and (later) workflow conditions cannot drift apart.

Mail servers in tests: `apps/api/src/test/mail-servers.ts` starts a real SMTP server (nodemailer's `smtp-server`, with its bundled self-signed localhost certificate) and a minimal IMAP server over TLS on loopback ports, so mailbox tests talk to real protocols instead of mocks. The tests run with `MAIL_DEV_RELAXED=1` (set in the harness) and switch the API to production rules per test to check that internal addresses and non-mail ports are refused. `pnpm --filter @niansmail/api dev:mailservers` (after a build) runs the same servers on fixed ports for trying the Mailboxes screen by hand; it prints the fake address and password to use. It also serves a test inbox page at http://127.0.0.1:2580 listing every message the app sent through it, so test emails can be read. Tests read the received messages back from the fake SMTP server instead (`parseMessage` in `mail-servers.ts`). Hostile-server tests use raw TCP and TLS servers (a megabyte reply with no line end, a server that sends one byte at a time, an endless IMAP line). None of this proves a real provider works.

Status of what has actually been run is recorded in PROJECT_STATUS.md only.

OAuth sign-in (`apps/api/src/modules/mailboxes/oauth*.test.ts`): `apps/api/src/test/fake-oauth.ts` is a model of Google's and Microsoft's sign-in (authorize page, token address with PKCE and refresh tokens, optional rotation, accounts that omit the refresh token or the mail permission). The fake SMTP and IMAP servers accept `AUTH XOAUTH2` only for tokens that fake issued. The tests drive the real endpoints against them, mutation-checked (each of eight safety rules was switched off in turn and a test failed). They prove our side of the exchange, not each provider's real behaviour, scopes or consent screens. The same fake runs in `dev:mailservers` so the buttons can be tried by hand.

Channel connections (`apps/api/src/modules/channel-connections/channel-connections.test.ts`, 31 tests): `apps/api/src/test/fake-myoperator.ts` models the three MyOperator calls (phone numbers, templates, send message) after its published Postman collection, with wrong key and company, a phone number not on the account, templates, an unknown template, no balance, a closed 24-hour window and failures; `apps/api/src/test/fake-twilio.ts` is a model of the two Twilio calls a check makes, including a Basic login check, wrong token, suspended and trial accounts, a number that is not on the account or cannot send SMS, and failures (busy, error, nonsense, an oversized answer, a redirect). The tests read back what was stored (encrypted, bound to its connection, absent from every column and the audit log) and cover roles, other workspaces, an unverified email and the rate limits. Ten safety rules were each switched off in turn and a test failed. The fakes prove our side, and a fake agreeing with our reading of the docs proves nothing about the real service: that is why the first real send (which failed on the reference id) was needed.

