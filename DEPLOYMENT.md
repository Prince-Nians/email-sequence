# DEPLOYMENT

NiansMail is two deployables plus Postgres: the **web app** (`apps/web`, Next.js) and the **API** (`apps/api`, NestJS), sharing `packages/shared`.
Status: the builds and the production-mode start were verified from a clean clone (install, build, start with SMTP, health 200, dev outbox 404). No cloud deployment has been performed yet.

## What must be true in production (the API enforces it at boot)
`NODE_ENV=production` · `PROXY_SECRET` set (same value in web and API) · `MAIL_TRANSPORT=smtp` with `SMTP_HOST` and `MAIL_FROM` · `ENABLE_DEV_OUTBOX` not `1` · `DATABASE_URL`, `ENCRYPTION_KEY` (32 bytes, base64), `SESSION_SECRET`.
`WEB_ORIGIN` must exactly equal the public web URL(s) (comma-separated); the API rejects browser requests from any other origin.

## Environment variables
| Where | Variable | Value |
|---|---|---|
| API | `NODE_ENV` | `production` |
| API | `DATABASE_URL` | Postgres URL (Neon/Supabase: include `?sslmode=require`) |
| API | `ENCRYPTION_KEY` | `openssl rand -base64 32` |
| API | `SESSION_SECRET` | `openssl rand -hex 32` |
| API | `PROXY_SECRET` | `openssl rand -hex 24` |
| API | `WEB_ORIGIN` | `https://your-app.vercel.app` (add custom domain too) |
| API | `API_HOST` | `0.0.0.0` on any host where the platform routes traffic to the container |
| API | `MAIL_TRANSPORT`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | your mail provider |
| API | `PORT` | set by Render/Railway/Fly; used automatically unless `API_PORT` is set |
| Web | `API_URL` | the API's public https URL |
| Web | `PROXY_SECRET` | same as the API's |
| Web | `TRUSTED_PROXY_HOPS` | `1` on Vercel (Vercel states the client IP as the last `X-Forwarded-For` entry) |

## Recommended layout (lowest risk)
Web on **Vercel**, API on an always-on host (**Render / Railway / Fly.io**), database on **Neon**.
Why the API is better on an always-on host: the rate limiter keeps counts in memory (needs one long-lived instance), the Argon2 password library is a native module, Prisma wants a stable connection pool, and milestone M5 adds background workers that poll the database continuously.

1. **Database**: create the Postgres database. Migrations run with `pnpm --filter @niansmail/api db:deploy`.
2. **API** (Render example): Build `pnpm install --frozen-lockfile && pnpm --filter @niansmail/shared build && pnpm --filter @niansmail/api build`; Start `pnpm --filter @niansmail/api db:deploy && node apps/api/dist/main.js`; health check `/api/v1/health`; run **one** instance.
3. **Web** (Vercel): New Project → import the repo → **Root Directory `apps/web`** → leave the Build Command at its default (`pnpm run build`; the web build script builds the shared package first) → set the web env vars → Deploy.
4. Copy the Vercel URL into the API's `WEB_ORIGIN`, redeploy the API.
5. Check `https://<web>/api/v1/health`, then sign up, verify the email, create a workspace.

## Vercel "Services" (one project for web and API)
Vercel can detect `apps/api` (NestJS) and `apps/web` (Next.js) and offers a multi-service project that needs a root `vercel.json`. Not recommended yet, for two reasons:
- In that setup `/api/*` is routed straight to the NestJS service, **bypassing the web app's `/api` proxy**. That proxy is what states the real client IP (proven with `PROXY_SECRET`); without it every visitor would share one rate-limit bucket. It needs a code change (API reading Vercel's forwarded IP) before it is safe.
- The serverless limitations above apply, and this codebase has not been tested on Vercel's NestJS runtime.
If you still choose it: use "Import single project" twice (web with root `apps/web`, API with root `apps/api`) rather than the Services preset, point the web project's `API_URL` at the API project's URL, and run migrations from your machine against the production database (`DATABASE_URL=... pnpm --filter @niansmail/api db:deploy`), not at serverless start-up.

## Gotchas
- Vercel Hobby is for non-commercial use; a business product needs Pro.
- Preview deployments get different URLs; add them to `WEB_ORIGIN` or their requests are rejected.
- CSV export streams through a Vercel function and stops at the function's time limit.
- `MAIL_FROM` must be a verified sender at your provider, or mail is rejected (the API logs the failure and the user-facing request still succeeds).
- Keep every secret in the host's environment settings, never in the repo.

## Troubleshooting
- **`Module not found: Can't resolve '@niansmail/shared'` during the web build**: the shared package is compiled into a git-ignored `dist/` folder, and a web-only build never creates it. Fixed in the web `build` script (it runs `pnpm --filter @niansmail/shared build` first). If you override the Build Command in Vercel, keep that step.
- **`/login` or `/signup` shows "The server could not be reached" (or a protected page shows "We couldn't load this page")**: the web app is up but cannot reach the API. Check `https://<web>/api/v1/health`: a 502 means the API is not deployed, is asleep, or the web project's `API_URL` is missing or wrong (it defaults to `http://localhost:4000`, which only exists on your own machine). Deploy the API first (steps 1-2), set `API_URL` to its public https URL, then redeploy the web project (Vercel applies new environment variables only to new deployments).

