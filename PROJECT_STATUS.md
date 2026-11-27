# PROJECT_STATUS

Last updated: 2026-11-27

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
Next: M3 Leads.

## Open decisions needing owner input
See DECISIONS.md "Open questions" (warm-up approach, billing/plan limits, unsubscribe scope, re-enrolment, hosting).
