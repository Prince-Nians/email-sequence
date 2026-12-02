# DECISIONS

Architecture and product decisions, newest last. Each has status, rationale, and what would change it.

## D-001 Modular monolith in a pnpm monorepo — Accepted
`apps/web` (Next.js), `apps/api` (NestJS, also hosts workers via a separate entrypoint), `packages/shared` (zod schemas, types, condition/filter DSL). One deployable backend image, two process roles (`api`, `worker`). No microservices.

## D-002 Postgres-backed durable queue instead of Redis/BullMQ (deviation) — Accepted
The brief prefers Redis + BullMQ. The dev machine has no Docker and no Redis, and, more importantly, the workflow engine's correctness depends on *transactional* coupling between state changes and scheduled work (outbox pattern). A `scheduled_actions` table claimed with `SELECT … FOR UPDATE SKIP LOCKED` gives:
- exactly-once *claim* semantics inside the same transaction as the state transition,
- durability with no second store to keep consistent,
- trivial recovery (lease expiry) and observability (plain SQL).
Trade-off: lower raw throughput than Redis (fine up to low millions of actions/day; mailbox send limits are the real bottleneck). The queue sits behind a `JobQueue` interface, so BullMQ can be added later for high-volume, non-transactional work (enrichment fan-out, webhooks delivery) without touching the engine. Revisit when sustained claim latency > 250 ms p95 or >50 workers.

## D-003 Prisma 6 as ORM + migrations — Accepted
Mature migrations, typed client. Raw SQL is used where needed (`SKIP LOCKED`, partial unique indexes, RLS). Pinned to v6.

## D-004 Tenant isolation: app-level scoping + Postgres RLS as backstop — Accepted
Every tenant table has `workspace_id NOT NULL`. All repository access goes through a workspace-scoped context. RLS policies (phase 2 hardening) enforce `workspace_id = current_setting('app.workspace_id')` so a missed `where` cannot leak data.

## D-005 Auth: server-side sessions in httpOnly cookies — Accepted
Opaque session id (hashed in DB), `httpOnly; Secure; SameSite=Lax`, CSRF via double-submit header for mutating requests. No JWTs in localStorage. Passwords hashed with argon2id. OAuth (Google/Microsoft) added with the mailbox milestone.

## D-006 Workflow graph model: versioned immutable graph JSON + normalized node/edge tables — Accepted
Editor saves a *draft* graph (JSON). Publishing validates and freezes it into an immutable `workflow_versions` row (graph JSON is the executable artifact; nodes/edges are derived for analytics). Executions pin to a version. Changing a workflow never mutates running executions; users choose "new enrolments only" (default) or an explicit migrate action (later).

## D-007 Product language: "Campaign" = a workflow + audience + settings — Accepted
Per brief, campaign and sequence are one concept. Sequence builder lives *inside* a campaign (tab "Sequence"), not as a separate top-level nav item.

## D-008 Builder UI: React Flow with a vertical, auto-laid-out "steps" presentation — Accepted
Screenshots (Apollo) show a simple vertical step list; the brief demands a node graph. We render a vertical auto-layout by default (non-technical friendly, add-step "+" between steps, branch lanes for if/else) on React Flow, with free canvas mode later.

## D-009 Open tracking is opt-in and labelled "estimated" — Accepted
Apple MPP / image proxies make opens unreliable. Metrics carry a provenance tag: `provider_confirmed | tracked | estimated`.

## D-010 Mailbox/provider integrations ship behind adapters, mock adapter labelled — Accepted
Real Gmail/Microsoft OAuth need client credentials we do not have. A `MockMailProvider` (dev only, clearly labelled in UI and API) lets the engine be tested end-to-end. Nothing is reported as "working" until verified with real credentials.

## D-011 Warm-up: scoped to legitimate, rate-limited, opt-in mechanisms — Accepted
No reputation manipulation or filter evasion. Phase 4+; architecture reserves a `WarmupProvider` interface only.

## D-012 Sign-up reveals whether an email is taken — Accepted
`POST /auth/register` returns 409 for an existing email. Hiding it would force "check your email" for everyone and hurt onboarding. Login, forgot-password and invitation preview stay uniform. Mitigations: per-IP rate limit on register; revisit if account-enumeration becomes a concern.

## D-013 Same-origin API through a Next.js route handler — Accepted (revised after security review)
The browser only talks to the web app; `app/api/[...path]/route.ts` forwards to the API. Cookies stay first-party (no CORS). It replaced a `next.config` rewrite because the review found the rewrite forwards client headers unchanged and adds no client IP, which broke rate limiting (one shared bucket, or a bucket the attacker chooses via `X-Forwarded-For`). Now the handler is the only thing allowed to state the client IP: it sends `x-nm-client-ip` plus `x-nm-proxy-secret`; the API believes the IP only when the secret matches (constant-time), otherwise it uses the socket address. Forwarded headers are never trusted on their own and there is no `trust proxy`. `TRUSTED_PROXY_HOPS` says how many proxies sit in front of the web app (0 = none, forwarded headers ignored). The API binds to `127.0.0.1` by default and `PROXY_SECRET` is mandatory in production.

## D-014 Mail transport — Accepted (dev only)
There is no real mail provider yet. `DevMailer` logs and keeps messages in memory; `GET /dev/outbox` exposes them; production boot refuses `MAIL_TRANSPORT=dev`. A real transport is required before any non-development deployment.

## D-015 CSV import is parsed in the browser and sent as small mapped batches — Accepted
The browser parses the file (papaparse), applies the column mapping, and posts batches of up to 500 already-mapped rows. This keeps large uploads out of a single request (serverless body limits), gives live progress and resume, and means the API only ever sees validated, bounded JSON. Batches carry an index and are applied in order, so a retry after a network failure cannot double-count. Trade-off: parsing cost is on the user's machine (fine to 100,000 rows; the cap is 100,000 and 25 MB) and the API cannot re-parse the original file later. Revisit if imports need to run unattended (then upload the file to object storage and parse in a worker).

## D-016 One filter language, two evaluators, kept equal by tests — Accepted
Filters, segments and (later) workflow conditions are the same JSON DSL in `packages/shared`. The API compiles it to parameterized SQL for lists, counts, bulk actions and exports; the in-memory evaluator runs it against one lead for the workflow engine. A parity suite runs generated conditions through both and fails on any difference, including null handling under NOT. Custom fields carry a type (text, number, date, yes/no) that decides which operators are allowed and how values compare. Import creates number and yes/no fields only when every filled cell fits (leading-zero values such as ZIP codes stay text).

## D-017 Soft delete with restore-on-re-add; names unique ignoring case — Accepted
Deleting a lead keeps the row (history, ids) and the unique `(workspace_id, email)` stays across deleted rows; adding the same email again restores it instead of creating a second row. Lists and segments cannot share a name that differs only by case, matching how tags already behave. Enforced in the service (a database expression index would not be representable in Prisma without drift); a race between two simultaneous creates could still produce two names differing only by case, which is harmless.

## D-018 Campaign triggers and entry filters reuse the lead filter language; only triggers with a real source are offered — Accepted
A campaign starts for a lead from one trigger: leads added by hand, added to a list, given a tag, status changed, a custom field updated, or a scheduled date and time. These are the events NiansMail itself produces (lists, tags, statuses and custom fields exist; a calendar and public webhook endpoints do not), so "webhook received" and "meeting booked" are shown greyed out with the reason instead of being offered. Who may start is an optional entry filter written in the same filter language as segments (D-016), and a Filter step uses it again mid-sequence: leads that do not match leave the sequence. Semantics chosen for the engine (M5), not yet enforced anywhere because nothing runs: a list trigger starts leads added after the campaign goes live, not those already in the list; entry filters are checked when a lead would start and again before each send.

## D-019 Drag and drop uses dnd-kit, within one lane — Accepted
Reordering steps by dragging (mouse, trackpad, touch) and by keyboard uses `@dnd-kit/core` and `@dnd-kit/sortable`, which handle pointer capture, auto-scroll and screen-reader announcements; writing that by hand would be less accessible and more code to maintain. A step can be moved above or below the others in its own lane (the main sequence or one branch of an if/else). Moving a step between lanes is not supported yet; delete and re-add, or use the up and down buttons, which remain.

## D-020 Mailboxes start with SMTP and IMAP, checked at connect time, both required — Accepted
The first mailbox provider is plain SMTP (sending) plus IMAP (reading replies), because it is the only one that can be built and tested end to end without third-party app credentials, and it covers Gmail, Outlook, Yahoo, Zoho and custom domains through app passwords. A mailbox is saved only if both logins work: replies must be readable, because stop-on-reply and positive-reply logic depend on them, and a send-only mailbox would keep emailing people who already answered. The check runs when connecting, when a password is replaced, and on demand ("Check now"); a failure is recorded on the mailbox with a plain-language reason and the engine must not send from a mailbox that is paused or whose last check failed. Google and Microsoft sign-in (OAuth) arrive as separate providers once app credentials exist. Unencrypted connections are not offered, and certificates must be trusted outside development.

## D-021 Connecting a mailbox is an outbound request to a user-chosen address, so it is fenced — Accepted
A user typing a server name makes the API open connections to it, which would let any signed-in user probe the network the API runs in. So: the name must resolve only to public addresses (every address in the answer is checked; one internal address refuses the name), the connection goes to the address that was checked rather than a second lookup, ports are limited to standard mail ports, redirects do not exist in these protocols, and check calls are rate limited per person and per workspace. A single flag, `MAIL_DEV_RELAXED`, lifts the address, port and certificate rules for local development and tests and is refused in production. Passwords are encrypted with AES-256-GCM using the workspace and mailbox ids as authenticated data, stored apart from the mailbox row, erased when a mailbox is removed, and never returned, logged or audited.

## D-022 A campaign draft is stored as one document; running it will use a compiled copy — Accepted
Saving a campaign stores the sequence tree, schedule, trigger and chosen mailbox as JSON on one `campaigns` row, validated by shared schemas (size, depth, step types, unique ids), with a version number so a save over a newer one is refused. This keeps editing simple and lets the editor evolve. The tables the engine needs (workflow versions, executions, scheduled actions) are not created yet; publishing will compile the draft into an immutable workflow version, so editing a draft can never change something that is running (WORKFLOW_ENGINE.md "versions"). Nothing runs from a draft today.

## D-023 Test emails are real but fenced — Accepted
"Send a test" sends a real message through the chosen mailbox so a person sees exactly what a lead would, including how their provider renders it. To keep that from being a way to send mail from someone's account to strangers it only goes to the mailbox's own address or to a member of the workspace, one message per call, labelled `[Test]` with a footer and a header, rate limited (30 an hour per person, 60 per mailbox), refused for a paused mailbox, and refused when a variable has no value and no fallback (the same rule that will block a real send). It skips waits, conditions and tracking and does not count against the mailbox's daily limit. People who have not verified their email cannot use any mailbox action that makes the server connect out (credential-guessing and abuse control, found in the security review).

## D-024 Templates are copied into a step, and the starter library is code, not rows — Accepted
Choosing a template in a campaign copies its subject and body into the step, so editing or deleting a template later never changes a campaign (and a campaign that is running will never change under anyone's feet). The starter library ships as a constant in the shared package, tested for quality (distinct, short, plain, every variable with a fallback, no spam phrases, renders cleanly for a lead with no details) and copied into a workspace only when someone adds it; names that already exist are skipped, never overwritten. The demo seed adds the same starters to a demo workspace and removes only the ones still unchanged. Starter text uses [square brackets] for what only the author knows, and the editor flags any that remain, because a message with "[Your name]" left in it reads as a form letter. The wording is a starting structure, not tested copy: what works depends on the audience.

## D-025 "Use a template" creates a draft campaign; ready-made sequences are built from the starter templates — Accepted
Using a template (or a ready-made sequence) creates a new saved draft campaign and opens it, rather than asking for a campaign first, because picking the content is the natural first step and a draft is harmless (nothing runs from one). Sequences are defined as a list of starter template ids with a wait in days, so there is one copy of each email's wording; the steps are generated when used, with fresh ids. Adding a template to an existing campaign is done from inside that campaign (the step's template picker), not from the Templates page.

## D-026 Google and Microsoft sign-in uses the same SMTP and IMAP, with an OAuth token — Accepted
"Continue with Google / Microsoft" connects a mailbox by OAuth 2.0 (authorization code with PKCE) and then uses the access token as the SMTP and IMAP login (XOAUTH2), through the same `MailProvider`, check, test-email and rate-limit code as a password mailbox. The alternative (the Gmail API and Microsoft Graph over HTTPS) was the original plan in INTEGRATIONS.md. It was not chosen *for now* because one code path, already tested and already fenced against outbound-connection abuse, is a much smaller thing to get right, and the sign-in itself (consent, tokens, refresh, revocation) is the risky part either way. **Consequence:** it inherits the hosting limit (Render's free plan blocks SMTP ports), and Google's `https://mail.google.com/` scope is "restricted", which needs Google's verification before the public can use it. Both are reasons to revisit the HTTPS APIs in M6, when sending is built. Other choices made with it: the sign-in runs in a small window (so a half-built campaign is never lost), and the window reports back through a broadcast channel rather than `window.opener`, which a provider's page can sever; the PKCE verifier is derived from the signed state's nonce and the session secret, so nothing is stored between the two requests; the address comes from the ID token and is proved by logging in to the real mail servers with the token, so no signature check of the ID token is needed and an address that does not belong to the signed-in account fails there; refresh tokens are encrypted in the existing credentials table with the mailbox bound in as authenticated data; a provider is offered only if the deployment has its credentials, and otherwise the button is shown greyed out rather than hidden. **Review follow-up:** the window's result page does not trust its address (an early version showed whatever `status`, `email` and `message` the address said, so a made-up link could print anyone's wording on our domain); the address carries a signed value bound to the person, the page reads it back from the server, and only a value the server vouched for is passed to the waiting dialog. The sign-in window also has its link back to the opening page cut (`opener = null`), because it can load pages we do not control.

## D-027 WhatsApp and SMS accounts are connected per workspace, not set in the environment — Accepted
Twilio and MyOperator credentials are entered in the app by an admin or owner and stored encrypted for that workspace (same sealing as mailbox passwords, workspace and connection bound in), not put in server environment variables. In a multi-customer product a server-wide Twilio or WhatsApp account would let every workspace spend one owner's money and send as one number; per-workspace connections are what customers need and what the earlier plan (INTEGRATIONS.md) already said. Connecting is allowed only for `integrations:manage` (admin, owner) because these accounts are billable. Twilio details are checked with two read-only calls before saving, as mailboxes are. **MyOperator was first saved without a check and said so**, because its API details could not be read; they were then taken from its published Postman collection, the check became a read-only look at its phone numbers, and a send test was added (the first real send failed until the optional reference id was sent as null, which is why the code now says so). An answer the app does not expect is still saved but labelled "not confirmed", so a documentation mismatch never locks a customer out. Credentials pasted into a chat are treated as exposed: they were not used or stored by the assistant, and the owner is told to rotate them.

## D-028 A test email may go to any address, once the person confirms it — Accepted (changes part of D-023)
D-023 limited test emails to the mailbox's own address or people in the workspace, so the feature could not be used to email strangers from someone's account. In use that was too tight: an owner testing a campaign wants to send it to their own other address (for example their work email) without inviting themselves to the team. Now the recipient is a plain address box. The mailbox's own address, the person's own, and teammates need nothing more; **any other address needs a tick** ("This address is mine, or the person agreed to get this test") and is limited harder: 3 an hour to one address and 20 an hour for the workspace, on top of the existing 30 an hour per person and 60 an hour per mailbox. The tick resets whenever the address changes. Everything still goes out labelled `[Test]`, with a test header and a footer, and the audit record says whether it went outside the workspace but never to whom. The tick is a statement the server cannot verify; the real backstops are the limits, the label, the verified-email requirement and the mailbox owner's own reputation with their provider. If abuse appears, the next step is to verify an address by a link sent to it before it can receive tests.

## Open questions (need owner input — defaults chosen, documented)
| # | Question | Default assumed |
|---|---|---|
| Q1 | Warm-up: third-party network, own pool, or defer? | Defer; interface only |
| Q2 | Billing provider & plan limits | Stripe; limits centralised in `entitlements`, values TBD |
| Q3 | Unsubscribe scope | Workspace-wide, permanent until re-consent |
| Q4 | Re-enrolment of a lead into the same campaign | Blocked by default, setting per campaign |
| Q5 | LinkedIn | Manual tasks only (human-in-the-loop); no automation |
| Q6 | Hosting | Container-based (Fly/Render/AWS); undecided |
