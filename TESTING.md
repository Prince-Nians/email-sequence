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

Status of what has actually been run is recorded in PROJECT_STATUS.md only.
