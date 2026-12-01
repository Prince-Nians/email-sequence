# DEPLOYMENT

NiansMail is two deployables plus Postgres: the **web app** (`apps/web`, Next.js) and the **API** (`apps/api`, NestJS), sharing `packages/shared`.
Status: the web app is deployed on Vercel. The API's build and start commands (the ones in `render.yaml`) were run from a clean clone with `NODE_ENV=production` on an empty database on Node 20: all migrations applied, health 200 in 3 s, `/dev/outbox` 404, sign-up returned 201 with `HttpOnly; Secure; SameSite=Lax` cookies, a request from a foreign origin was rejected (403), and an unreachable mail server did not break sign-up. **Not yet verified:** an actual Render deploy, a real Neon database, a real mail provider, and Node 22/24 (Render's default is newer than the Node 20 used for that check).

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
| API | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | optional; turn on "Continue with Google" (both or neither). Created in the Google Cloud console, see INTEGRATIONS.md. Set as secrets on the host, never in git or chat |
| API | `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT` | optional; turn on "Continue with Microsoft" (id and secret both or neither). `MICROSOFT_TENANT` defaults to `common`. The Microsoft client secret expires |
| Web | `API_URL` | the API's public https URL |
| Web | `PROXY_SECRET` | same as the API's |
| Web | `TRUSTED_PROXY_HOPS` | `1` on Vercel (Vercel states the client IP as the last `X-Forwarded-For` entry) |

## Recommended layout (lowest risk)
Web on **Vercel**, API on an always-on host (**Render / Railway / Fly.io**), database on **Neon**.
Why the API is better on an always-on host: the rate limiter keeps counts in memory (needs one long-lived instance), the Argon2 password library is a native module, Prisma wants a stable connection pool, and milestone M5 adds background workers that poll the database continuously.

### Runbook: Neon + Render (`render.yaml`) + Vercel
1. **Database (Neon).** Create a project in **AWS US East 2 (Ohio)**, the same region `render.yaml` uses for the API (the API makes several database calls per request, so keep them close; if you choose another region, change `region` in `render.yaml` before creating the Blueprint, because it cannot be changed afterwards). In *Connect*, turn **Connection pooling off** and copy the connection string: the API is one long-lived process and `prisma migrate deploy` needs a direct connection. It must include `sslmode=require` (Neon's default `channel_binding=require` can stay; if Prisma ever reports a channel-binding error, remove that one parameter). Adding `&connect_timeout=15` helps when Neon wakes from idle. Never paste the string anywhere except Render's environment form; if it was shared in a chat or a file, reset the database role's password in Neon first. Keep it secret.
2. **Mail.** The API will not start in production without a working SMTP setup. For a first test the quickest is a Gmail address with 2-step verification and an *app password* (host `smtp.gmail.com`, port 587, user = the address, `MAIL_FROM` = the same address). For real use, a transactional provider (Resend, Brevo, Postmark, SES, Mailgun) with a verified sender or domain; check the provider's current free limits.
3. **API (Render).** *New → Blueprint*, connect the GitHub repo, keep the file path `render.yaml`. Render lists the `sync: false` values to fill in: `DATABASE_URL` (step 1), `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` (step 2). `ENCRYPTION_KEY`, `SESSION_SECRET` and `PROXY_SECRET` are generated for you. Create it; the first build takes a few minutes. The start command applies database migrations before the API boots.
4. **Check the API.** Open `https://<service>.onrender.com/api/v1/health`: expect `{"data":{"status":"ok","db":"up",...}}`. In the Render dashboard open the service's *Environment* tab and copy `PROXY_SECRET`.
5. **Web (Vercel).** Project → Settings → Environment Variables (Production): `API_URL` = `https://<service>.onrender.com` (no trailing slash), `PROXY_SECRET` = the value from step 4, `TRUSTED_PROXY_HOPS` = `1`. Then **Redeploy** (new variables apply only to new deployments).
6. **Check the whole path.** `https://<web>/api/v1/health` should now return 200 through the web app; then sign up, verify the email, create a workspace.
7. If the web URL is not `https://email-sequence-eta.vercel.app`, change `WEB_ORIGIN` in `render.yaml` (or in the Render dashboard) to the real URL; add a custom domain or preview URLs comma-separated.

**Free plan caveat.** `render.yaml` sets `plan: free`. A free Render service sleeps after 15 minutes without traffic and takes about a minute to wake, so the first request after a pause can time out (retrying works). Change the instance type in the Render dashboard for an always-on API; this matters more once background workers arrive in M5. The in-memory rate limiter also assumes one instance.

## Demo data (optional)
A fresh production workspace is empty. `seed:demo` fills **one existing workspace** with 36 invented leads at invented companies, 4 custom fields, tags, 3 lists, 4 segments and some notes, so there is something to look at. It does not copy your local database, on purpose: that holds test accounts whose passwords were shared in chat, and leads at real domains (for example w3.org, nasa.gov) that a future campaign could actually email. Every seeded address ends in `.example`, a reserved domain that cannot reach a real mailbox.

How it behaves: it needs an account that already exists and owns or administers the workspace (sign up in the app first); it never creates accounts or touches other workspaces; it previews by default and writes only with `--apply`; it skips any lead whose address already exists in the workspace and never edits it; it prints the host and database it is about to use (never the password); and it does not read `.env` files, so the target database must be named explicitly.

Against Neon, from your own machine (put the real `DATABASE_URL` in the git-ignored `.env.render` first; the subshell keeps those variables out of your normal terminal session):
```bash
cd /Users/prince/Desktop/niansmail
pnpm --filter @niansmail/api build
( set -a; source .env.render; set +a; pnpm --filter @niansmail/api seed:demo -- --email YOUR_SIGNUP_EMAIL )            # preview
( set -a; source .env.render; set +a; pnpm --filter @niansmail/api seed:demo -- --email YOUR_SIGNUP_EMAIL --apply )    # write
```
Add `--workspace <slug>` if the account has several workspaces (the tool lists them). To remove it later, add `--remove` (preview) and `--remove --apply`: it deletes leads whose source is `demo` and whose address ends in `.example`, then deletes only the lists, tags, segments and custom fields with the demo's names that nothing else uses (a list that now holds your own leads, a segment you edited, or a field with real values all stay). Caveat: an empty list that already had one of the demo names before seeding is treated as demo's and removed too.

## Vercel "Services" (one project for web and API)
Vercel can detect `apps/api` (NestJS) and `apps/web` (Next.js) and offers a multi-service project that needs a root `vercel.json`. Not recommended yet, for two reasons:
- In that setup `/api/*` is routed straight to the NestJS service, **bypassing the web app's `/api` proxy**. That proxy is what states the real client IP (proven with `PROXY_SECRET`); without it every visitor would share one rate-limit bucket. It needs a code change (API reading Vercel's forwarded IP) before it is safe.
- The serverless limitations above apply, and this codebase has not been tested on Vercel's NestJS runtime.
If you still choose it: use "Import single project" twice (web with root `apps/web`, API with root `apps/api`) rather than the Services preset, point the web project's `API_URL` at the API project's URL, and run migrations from your machine against the production database (`DATABASE_URL=... pnpm --filter @niansmail/api db:deploy`), not at serverless start-up.

## Gotchas
- Vercel Hobby is for non-commercial use; a business product needs Pro.
- Preview deployments get different URLs; add them to `WEB_ORIGIN` or their requests are rejected.
- CSV export streams through a Vercel function and stops at the function's time limit.
- `MAIL_FROM` must be a verified sender at your provider, or mail is rejected. Sign-up and forgot-password still succeed and the failure is logged (reason and SMTP code, never the recipient); "Resend verification" and invitations answer 503 with a plain message, and a failed invitation email leaves no pending invitation behind.
- Render sets `NODE_ENV=production` at runtime only. The build command installs with `NODE_ENV=development` on purpose: with production, pnpm would skip the build tools.
- Node version: Render's default is newer than the Node 20 used for local verification. If the build or boot fails on the Node version, set `NODE_VERSION` in the Render environment (the API requires Node 20 or newer).
- **Render's free plan cannot reach SMTP ports 25, 465 and 587** (it blocks outbound traffic to them since September 2025; a paid instance type lifts it for 465 and 587, and per reports not for 25). Two effects: (1) the app's own system emails (sign-up verification, password reset, invitations) fail on the free plan if `SMTP_PORT` is 465 or 587, so use a provider that offers port 2525 (for example Brevo, Mailgun, SendGrid, Postmark or SMTP2GO) or upgrade the instance; (2) **connecting a Gmail, Outlook, Yahoo or Zoho mailbox from the production API fails at the SMTP check**, because those providers use 465 or 587. IMAP (993) is not on the blocked list. Mailbox connections work normally in local development. Sending mail from mailboxes (milestone M6) has the same constraint, so plan a paid instance, a host that allows SMTP, or provider HTTP APIs (Gmail and Microsoft sign-in) before relying on production for mailboxes.
- Google and Microsoft sign-in comes back to `<WEB_ORIGIN>/api/v1/oauth/<provider>/callback`; register exactly that address with each provider (INTEGRATIONS.md). Without the client ids and secrets the buttons are greyed out and nothing else changes. `OAUTH_DEV_BASE` is for a developer machine only and is refused in production.
- Mailbox connections open outbound connections to servers users type in. The API refuses private addresses and non-mail ports; never set `MAIL_DEV_RELAXED=1` in production (the API refuses to boot with it).
- Three new migrations, `m4_mailboxes`, `m6_campaign_drafts` and `email_templates`, are applied by the start command's `prisma migrate deploy` the first time the new version boots on Render, against the Neon database. They only add tables.
- Keep every secret in the host's environment settings, never in the repo.

## Troubleshooting
- **`Module not found: Can't resolve '@niansmail/shared'` during the web build**: the shared package is compiled into a git-ignored `dist/` folder, and a web-only build never creates it. Fixed in the web `build` script (it runs `pnpm --filter @niansmail/shared build` first). If you override the Build Command in Vercel, keep that step.
- **`/api/v1/health` on the web URL returns 502 "The server could not be reached"**: open the Vercel project's **Logs** (Runtime Logs) and look for `The /api proxy could not reach the API`. The `target` line says what the web app tried to reach: *API_URL is not set* (variable missing, wrong environment, or no redeploy since adding it), *not a valid URL* (missing `https://`), or the API's address with a `reason` such as `ENOTFOUND` (typo in the host) or `ECONNREFUSED`/timeout (API down or asleep: open its own `/api/v1/health` first). The web app tolerates spaces, a trailing slash and a pasted `/api/v1` in `API_URL`.
- **`/login` or `/signup` shows "The server could not be reached" (or a protected page shows "We couldn't load this page")**: the web app is up but cannot reach the API. Check `https://<web>/api/v1/health`: a 502 means the API is not deployed, is asleep, or the web project's `API_URL` is missing or wrong (it defaults to `http://localhost:4000`, which only exists on your own machine). Deploy the API first (steps 1-2), set `API_URL` to its public https URL, then redeploy the web project (Vercel applies new environment variables only to new deployments).
- **Render build fails with `pnpm: command not found`**: put `corepack enable &&` in front of the build command (the repo pins pnpm through `packageManager`). Render's docs describe pnpm as supported; this has not been exercised on a real Render build yet.
- **API crashes at boot with `Invalid environment configuration. Problem keys: ...`**: the named variables are missing or malformed (`ENCRYPTION_KEY` must decode to 32 bytes, `SESSION_SECRET` and `PROXY_SECRET` need at least 16 characters, `SMTP_HOST` and `MAIL_FROM` are required). Values are never printed.
- **Forms fail with "This origin is not allowed to make requests." (403)**: `WEB_ORIGIN` does not exactly match the address in the browser's address bar (scheme, host, no trailing slash).

