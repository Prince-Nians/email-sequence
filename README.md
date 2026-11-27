# NiansMail

Multichannel sales-engagement platform. Start with [PRD.md](PRD.md), [ARCHITECTURE.md](ARCHITECTURE.md), [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) and [PROJECT_STATUS.md](PROJECT_STATUS.md).

## Setup
Requirements: Node 20+, pnpm 10, PostgreSQL 16 (no Docker/Redis needed; see DECISIONS D-002).
```bash
pnpm install
cp .env.example .env        # then fill ENCRYPTION_KEY (openssl rand -base64 32) and SESSION_SECRET
createdb niansmail && createdb niansmail_test
pnpm --filter @niansmail/shared build
pnpm db:migrate             # applies Prisma migrations
pnpm dev:api                # http://localhost:4000/api/v1/health
pnpm dev:web                # http://localhost:3000
```
Checks: `pnpm typecheck && pnpm lint && pnpm test && pnpm build` (see TESTING.md).

Deploying: see [DEPLOYMENT.md](DEPLOYMENT.md).
