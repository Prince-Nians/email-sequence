# PROJECT_STATUS

Last updated: 2026-11-27 (M3 complete)

## Milestone M1 — Foundation: **complete, with the gaps listed below**

### Done (verified by running it)
- Monorepo: pnpm workspaces (`apps/api`, `apps/web`, `packages/shared`), Prettier, `.env.example`, CI workflow file.
- `packages/shared`: role/permission matrix, API error/envelope types, condition/filter DSL with limits + in-memory evaluator. **9 tests pass.**
- `apps/api` (NestJS 11): validated env config, pino logging with redaction, Prisma service, global error envelope, `GET /api/v1/health`, worker entrypoint (no processors yet). **2 tests pass** against real Postgres (`niansmail_test`); built output boots and serves health and the 404 envelope.
- Database: Prisma migration `init` applied to `niansmail` and `niansmail_test`: users, sessions, workspaces, workspace_members, invitations, email_verification_tokens, password_reset_tokens, audit_logs.
- `apps/web` (Next.js 16, Tailwind 4): design tokens, UI kit (Button, Badge, Input, Card, Skeleton, EmptyState, Stat), responsive sidebar shell, dashboard shell, honest "Not built yet" pages for unbuilt modules. **2 tests pass**; `typecheck`, `lint`, `build` pass; dashboard checked visually in the browser pane.
- Docs: PRD, ARCHITECTURE, DATABASE_SCHEMA, DEVELOPMENT_PLAN, DESIGN_SYSTEM, API_DOCUMENTATION, INTEGRATIONS, SECURITY, WORKFLOW_ENGINE, TESTING, DECISIONS, README. Briefs and the two supplied screenshots are in `docs/`.

### Known gaps / not verified
- CI workflow has **not been run** (no git repo or GitHub remote yet; project is not `git init`-ed).
- No Docker or Redis on this machine; queue is Postgres-based by design (DECISIONS D-002).
- Dashboard numbers are static zeros: no data source until M2/M8. No auth yet, so nothing is protected.
- Reference screenshots arrived in chat (Reply.io and Apollo, 20 images) but are not saved in `docs/references/` yet; only two Apollo editor shots are.
- Context7, Figma, Mobbin, Postman connectors require sign-in and were not used; Serena failed to connect. Mobbin research and design-handoff skills not yet run.
- RLS, rate limiting, CSRF and Sentry are designed (SECURITY.md) but not implemented.
- Running `next build` with `NODE_ENV=development` in the shell breaks the build; use a clean env.
- Port 3000 on this machine is used by another process; use `pnpm --filter @niansmail/web dev:alt` (3100).

## UI redesign pass (2026-11-27) — done
First UI was rejected as generic. Rebuilt on Zapmail's real product look (viewed on zapmail.ai) plus structure from the supplied Reply/Apollo screenshots. New: grouped sidebar, Home checklist, Campaigns list + create dialog, working client-side sequence builder (nested if/else, validation). Web tests 6 pass (shared 9, api 2); typecheck, lint, build pass; checked visually in the browser pane.
Second pass (after the user signed in to Apollo and Instantly in the browser pane; read-only, no account changes): added dark theme with toggle, Mailboxes screen (table shell, connect dialog marked unavailable until M4), campaign Settings tab (mailboxes, schedule and limits, stop rules and tracking; tested validation, 8 web tests). Findings recorded in DESIGN_SYSTEM.md.
Third pass (polish): serif display type, gradient hero with animated sequence art, depth tokens, motion system, ⌘K palette, coloured step categories, dotted builder canvas, illustrated empty states, page transitions. Checked visually in light and dark.
Fourth pass: public pages built: marketing homepage `/`, `/login`, `/signup` (shared zod schemas, 13 shared tests; forms validate then state nothing was sent). The old `/` redirect to the dashboard was removed; the app is reached at `/dashboard`.
Fifth pass: swapped to Hedvig Letters Serif and Manrope; hero, header, container and rhythm rebuilt to zapmail.ai measurements; animated login/signup showcase; smooth scrolling and a production preview (`web-prod`). Headline measured 135px/124px/-4.7px at x=48 w=747, matching zapmail.ai.
Sixth pass: homepage extended with Zapmail-style sections: two three-card rows with grainy gradient stages and illustrative panels, comparison table, full-width wordmark footer, violet scrolled header. Checked on desktop, light, and mobile (no horizontal overflow).
Not done: onboarding wizard (M2), Templates three-pane (M6), Leads/Settings screens, email variants and composer toolbar. Mobbin and Figma connectors need `/mcp` authorization and were not used.

## Milestone M2 — Auth, workspaces, onboarding: complete, security-reviewed
Done and verified: register, login, logout, email verification, forgot and reset password, server sessions with CSRF, `/me`; workspaces (create, switch, rename), members and roles, invitations (create, preview, accept, revoke), tenant isolation. Web: same-origin proxy, protected routes, real login and sign-up, onboarding wizard (3 steps, creates the workspace), workspace switcher, log out, verify banner, Settings (Profile, Workspace, Team), dev mail tray. Independent security review found 11 issues (2 high, 2 medium, 7 low); all fixed with regression tests. Tests: API 45 (stable across repeated runs), shared 17, web 12. Walked through in the browser: sign-up, onboarding, workspace, email verification, invite, second account joining.
Not done: real mail transport, shared rate limiter, RLS, 2FA, password change and "sign out other devices" in Settings, API keys, notifications, audit-log viewer, dashboard counts (no data until M3+).
Next: M3 Leads (below).

## Milestone M3 — Leads: complete (one stated gap)
Done and verified:
- **API** (`/workspaces/:id/...`, see API_DOCUMENTATION.md): leads CRUD with soft delete and restore-on-re-add, keyset pagination, search (trigram), filters compiled from the shared condition DSL to parameterized SQL, tags, lists, segments (saved filters with live counts), typed custom fields, notes and activity timeline, bulk actions (set-based SQL, up to 100k rows), duplicate detection and merge, streaming CSV export with formula-injection guard, chunked and idempotent CSV import (up to 100,000 rows, batches of 500, resumable).
- **Web**: Leads table (search, sort, filter builder, select-all-matching, bulk bar, export, add lead), lead profile (details, custom fields, tags, lists, notes, activity, delete), import wizard (upload, column matching with auto-detect and custom-field creation with type inference, options, progress, per-row error report), Lists, Segments, Settings > Custom fields, dashboard lead count and setup checklist.
- **Tests**: API 78 passed (tenant isolation, role permissions, filter-compiler parity with the in-memory evaluator, import, export, bulk, merge, security regressions); shared 23; web 23. Performance suite (`PERF=1`, 100,000 leads, real Postgres) passed: first page 12 ms, contains-search 77 ms, name search 168 ms (slowest), filters 14-46 ms, sort by name 55 ms, 80k-deep keyset page 3 ms, bulk tag of 25,000 leads 586 ms. All inside the M3 target (p95 < 300 ms); these are medians of repeated runs on a development laptop, not production figures.
- **Walked through in the browser** (desktop, plus a 375px check for horizontal overflow on every new screen): CSV import end to end (invalid and formula rows reported by row number, re-import updating existing leads), table, numeric custom-field filter, saving and opening a segment, lists (create, duplicate-name error, delete), custom fields (add, delete), profile (edit, note, activity), bulk status change, export headers, dashboard count.
- Bugs the browser pass found and fixed (each has a test where it was testable): sign-up style forms losing a field when two fields were set in one handler (`useForm.patch`); wrong bulk-status confirmation text; activity log claiming `custom` and `owner` changed when they had not (API change detection, regression test); list and segment names accepted when only the case differed (regression test); CSV download losing its filename through the web proxy; custom fields created by import were always text (now number and yes/no are inferred); raw operator codes in segment summaries.
- **Deployment fix**: Vercel failed with "Can't resolve @niansmail/shared" because `packages/shared/dist` is git-ignored and Vercel only ran the web build. The web build script now builds the shared package first; verified by deleting `dist` and `.next` and building from scratch.

Not done / not verified:
- Duplicate detection and merge exist in the API (tested) but have **no screen yet**.
- Bulk actions on "every lead in a segment" are not supported (select leads on the page, or use a filter).
- Role-based UI gating (viewer/member hiding write actions) was verified only through API permission tests, not by signing in as those roles.
- New screens were not checked in dark theme.
- `lead_consents` and `enrichment_records` (DATABASE_SCHEMA.md) are not built; consent capture arrives with sending (M6).
- Import is parsed in the browser; a 100,000-row file was exercised in the API performance suite, not through the browser wizard.
- Vercel, Render and Neon deployment has not been completed; the SMTP transport still has not been tested against a live provider.
Next: M4 Mailboxes.

## Theme default (2026-11-27)
The site and app now load in light theme regardless of the visitor's system setting; dark is opt-in. Theme toggle added to the marketing header and the auth/onboarding screens (the app sidebar and ⌘K already had one). Verified in the browser with a dark system setting and nothing saved (loads light), toggling to dark on the homepage top to bottom, persistence across pages, the auth toggle, and the mobile header at 375 and 320 px (the new button first made "Log in" wrap; spacing tightened and verified). Visitors who previously chose dark keep it.

## Deployment preparation (2026-11-27)
- Web is live on Vercel. Two deploy problems found and fixed: the shared package was not built on Vercel (web build script now builds it), and login/signup crashed when no API was reachable (forms now render, a clear error page covers the rest).
- API: `render.yaml` Blueprint added (Render service, generated secrets, prompts for database and SMTP values) and a runbook in DEPLOYMENT.md. The build and start commands were run from a clean clone in production mode on an empty database (see DEPLOYMENT.md for exactly what was checked). That run found a real bug: with an unreachable SMTP host, sign-up returned 500 after creating the account. Fixed (sign-up no longer depends on mail; resend and invitations return a plain 503; mail errors are logged without recipient addresses) with regression tests that fail on the old code. API tests: 82 passed.
- Not done: the Render, Neon and mail-provider setup itself (needs the owner's accounts); no real SMTP provider has been tried; Node 22/24 untested.

## Demo data seed (2026-11-27)
`pnpm --filter @niansmail/api seed:demo` fills one existing workspace with 36 invented leads (reserved `.example` addresses), custom fields, tags, lists, segments and notes; preview by default, `--apply` to write, `--remove` to undo. Copying the local dev database was deliberately not done (test accounts with known passwords; leads at real domains). Tests (10, API suite now 92 passed): dataset integrity, idempotency, isolation between workspaces, no overwrite of existing leads, type-clash refusal, removal rules, target selection, argument parsing; two safety rules were mutation-checked. Walked through on the local database with the real command (preview, apply, second apply adds nothing, remove) and in the app (leads, search, segments, lists, a profile with note and timeline). **Not yet run against Neon**: that needs your database credentials, so you run it (command in DEPLOYMENT.md).

## Campaign editor: channels up front (2026-11-27)
`/campaigns/new` now shows the four channels (Email, LinkedIn, WhatsApp, SMS) in a bar directly under the campaign name, above the tabs, so they are visible on every tab. Each card says what the channel does and where it stands, shows how many steps use it, and a click adds a step on that channel. The Add-a-step menu starts with a Channels group (previously email sat under "Actions" and LinkedIn at the bottom under "Manual tasks"). The tab that was "Mailboxes" is now **Sending**: a card per channel with its status, what it needs, usage in this sequence and an action; the mailbox note moved there from Settings. WhatsApp and SMS steps can be drafted but are reported as "not connected" and cannot send: those adapters, consent handling and Twilio/WhatsApp Business connections are milestone M7 (INTEGRATIONS.md). LinkedIn stays tasks for a person, never automated. Verified in the browser on desktop and at 375 px (no horizontal overflow), light and dark; web tests 34 pass. Nothing about this is saved yet: the campaign draft still lives in the browser tab until M6.

## Open decisions needing owner input
See DECISIONS.md "Open questions" (warm-up approach, billing/plan limits, unsubscribe scope, re-enrolment, hosting).
