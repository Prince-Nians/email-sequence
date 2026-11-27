# TESTING

| Level | Tool | Scope | Command |
|---|---|---|---|
| Unit (shared) | Vitest | condition/filter DSL, permissions, scheduling math, state transitions | `pnpm --filter @niansmail/shared test` |
| Unit/integration (api) | Vitest (+ real Postgres test DB `niansmail_test`) | services, tenancy isolation, engine concurrency, webhooks | `pnpm --filter @niansmail/api test` |
| Web | Vitest + Testing Library | components, forms | `pnpm --filter @niansmail/web test` |
| E2E | Playwright | 16 journeys from the brief | `pnpm e2e` (from M2) |
| Static | tsc, ESLint, Prettier | all | `pnpm typecheck && pnpm lint` |

Rules: engine tests (WORKFLOW_ENGINE §11) are a gate for M6. Every bug gets a regression test. Cross-workspace access tests for every new tenant resource. DB tests run against a real Postgres (no mocks for SKIP LOCKED/constraints); each suite uses an isolated schema or truncates tables. CI (`.github/workflows/ci.yml`) runs install → typecheck → lint → test → build with a Postgres service.

Status of what has actually been run is recorded in PROJECT_STATUS.md only.
