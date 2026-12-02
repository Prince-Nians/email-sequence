# API_DOCUMENTATION

Base: `/api/v1`. JSON. Cookies for auth (web); API keys (`Authorization: Bearer nm_…`) in a later milestone.

Envelope: success `{ "data": …, "meta": { "nextCursor": "…" } }`; error `{ "error": { "code": "VALIDATION_ERROR", "message": "…", "details": [...], "requestId": "…" } }`.
Error codes: `VALIDATION_ERROR 400, UNAUTHENTICATED 401, FORBIDDEN 403, NOT_FOUND 404, CONFLICT 409, RATE_LIMITED 429, INTERNAL 500`.
Pagination: `limit` (≤100), `cursor`. Sort: `sort=createdAt:desc`. Idempotency: `Idempotency-Key` header on POST enrol/send/billing.

## Implemented
Auth: cookie `nm_session` (httpOnly, SameSite=Lax, Secure in production) plus readable `nm_csrf`. Mutating requests from a logged-in client send `X-CSRF-Token` (the `nm_csrf` value). Browsers call the web app's `/api/*` (a route handler) which forwards to the API (same origin) and states the client IP using `PROXY_SECRET`. Mutating requests carrying an `Origin` header must come from `WEB_ORIGIN`.

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/health` | none | Liveness and DB check |
| POST | `/auth/register` | none (rate-limited) | `{name,email,password}` creates user, sends verification email, logs in. 409 if the email exists |
| POST | `/auth/login` | none (rate-limited) | `{email,password}`; one identical 401 for wrong password or unknown email |
| POST | `/auth/logout` | session+CSRF | Revokes the session |
| POST | `/auth/verify-email` | none | `{token}` single-use, 24h |
| POST | `/auth/resend-verification` | session+CSRF | 3 per hour |
| POST | `/auth/forgot-password` | none | `{email}`; always 200, sends mail only if the account exists |
| POST | `/auth/reset-password` | none | `{token,password}` single-use, 1h; revokes all sessions |
| GET / PATCH | `/me` | session (+CSRF on PATCH) | User, workspaces with roles, active workspace; update name |
| POST | `/workspaces` | session+CSRF | `{name,timezone?,onboarding?}`; caller becomes owner and the workspace becomes active |
| GET | `/workspaces` | session | Caller's workspaces |
| GET / PATCH | `/workspaces/:id` | member / `workspace:manage` | Read, rename, set time zone |
| POST | `/workspaces/:id/switch` | member | Sets the session's active workspace |
| GET | `/workspaces/:id/members` | member | Members with roles |
| PATCH | `/workspaces/:id/members/:userId` | `members:manage` | `{role}`; only owners change owners; never leaves zero owners |
| DELETE | `/workspaces/:id/members/:userId` | `members:manage`, or self | Remove or leave |
| GET / POST | `/workspaces/:id/invitations` | `members:manage` | List pending; `{email,role}` (admin/member/viewer), 7-day link by email. The inviter's email must be verified |
| DELETE | `/workspaces/:id/invitations/:invitationId` | `members:manage` | Revoke |
| GET | `/invitations/preview?token=` | none (rate-limited) | Workspace name, role, email for the invite page |
| POST | `/invitations/accept` | session+CSRF | `{token}`; the logged-in email must match the invitation |
| GET | `/dev/outbox` | none; only registered when `ENABLE_DEV_OUTBOX=1` and `NODE_ENV` is development/test | Emails the dev mail transport would have sent |

### Leads (M3) — all under `/workspaces/:id`
Read endpoints need `lead:read` (every role); writes need `lead:write` (owner, admin, member); export needs `lead:export`; custom-field changes need `workspace:manage`. Mutations need the CSRF header like everything else.

| Method | Path | Description |
|---|---|---|
| GET | `/leads` | Query: `limit` (≤100), `cursor`, `sort` (`createdAt`, `lastActivity`, `email`, `name`, `company`), `dir`, `q` (search name, email, company), `listId`, `segmentId`, `filter` (JSON condition), `total=1` for a count. Keyset pagination: `meta.nextCursor` |
| GET | `/leads/count` | Same filters, returns `{total}` |
| GET | `/leads/export` | Streams CSV for the same filters. Cells starting with `= + - @` are prefixed so spreadsheets do not run them. Audited |
| GET | `/leads/duplicates` | Up to 50 groups of probable duplicates for review: same LinkedIn URL, same phone, or same first and last name at the same company (email is already unique) |
| POST | `/leads/merge` | `{primaryId, duplicateIds[≤20]}` fills the primary's empty fields, moves tags, lists, notes and history onto it, and deletes the duplicates |
| POST | `/leads/bulk` | `{selection, action}`; selection is `{ids[≤1000]}` or `{all:true, filter?, q?, listId?}`; actions: `add_tags`, `remove_tags`, `set_status`, `assign_owner`, `add_to_list`, `remove_from_list`, `delete`. Set-based SQL, up to 100,000 rows. Returns `{affected}` |
| POST | `/leads` | Create. 409 if the email exists; re-adding a deleted lead restores it |
| GET / PATCH / DELETE | `/leads/:leadId` | Read with notes, activity, lists, owner; partial update (activity records only fields that changed); soft delete |
| PUT | `/leads/:leadId/tags` | `{tags[]}` replaces the lead's tags |
| POST | `/leads/:leadId/notes` | `{body}` |
| GET / DELETE | `/tags`, `/tags/:tagId` | Tags with counts. Tag names are matched ignoring case |
| GET / POST / PATCH / DELETE | `/lists`, `/lists/:listId` | Fixed groups. Names are unique ignoring case (409) |
| GET / POST / PATCH / DELETE | `/segments`, `/segments/:segmentId` | Saved filters `{name, filter}`; each listing includes a live `count`. Filters are validated against the field whitelist, operator-per-type table and size/depth limits |
| GET / POST / DELETE | `/custom-fields`, `/custom-fields/:key` | `{key, label, type: text|number|date|boolean}`. Deleting removes the stored values from every lead |
| GET / POST | `/imports` | List recent imports; `POST {filename, totalRows (≤100,000), duplicates: skip|fill_empty|overwrite, listId?, tags[], source?}` starts one |
| POST | `/imports/:importId/batches` | `{batchIndex, rows[≤500]}`. The browser parses the CSV and maps columns, so each row is already keyed by lead field (`email`, `firstName`, …) or `custom.<key>`. Idempotent per `batchIndex`, so a retry never double-counts |
| POST | `/imports/:importId/complete` | Finalizes counts. `GET /imports/:importId` returns progress and per-row errors |

Filter conditions are the shared DSL (`packages/shared/src/conditions.ts`): rules `{type:'rule', field, operator, value}` and groups `{type:'group', op:'AND'|'OR'|'NOT', children[]}`. Fields are a whitelist (system fields, `tags`, `lists`, and `custom.<key>`).

### Mailboxes (`/workspaces/:id/mailboxes`)
Three providers: `smtp_imap` (any account reachable over SMTP and IMAP with a password: Gmail, Outlook, Yahoo and Zoho with an app password, custom domains with their own server settings), and `google` and `microsoft` (signed in through the provider with OAuth; the same servers with an access token). A signed-in mailbox has no password: `PUT /mailboxes/:mid/credentials` is refused for it (400). Reading a mailbox needs `campaign:read` (every role); everything else needs `mailbox:manage` (member, admin, owner). **No response ever contains the password.**

| Method | Path | Notes |
|---|---|---|
| GET | `/mailboxes` | The workspace's mailboxes (deleted ones are not listed) |
| GET | `/mailboxes/oauth` | `campaign:read`. `{google: boolean, microsoft: boolean}`: which "Continue with" buttons this server has credentials for |
| POST | `/mailboxes/oauth/:provider/start` | `mailbox:manage`, verified email, 20 an hour per person. `:provider` is `google` or `microsoft` (404 otherwise). Returns `{url}`: the provider's sign-in address (signed `state`, PKCE challenge, our redirect address, mail scopes; never the client secret). **503** with a plain message when this server has no credentials for the provider. Nothing is saved until the callback |
| POST | `/mailboxes/test` | `{email, password, smtp:{host,port,security,username?}, imap:{…}}`. Connects to both servers and saves nothing. 200 with `{ok, smtp:{ok,message?,detail?}, imap:{…}}` |
| POST | `/mailboxes` | Same body plus `fromName?`, `dailyLimit?` (1 to 500, default 30). Checks both servers first; if either fails, **400 `VALIDATION_ERROR` with `details` = the check result** and nothing is saved. On success 201 with the mailbox. 409 if the address is already connected; connecting a removed address restores it |
| GET / PATCH | `/mailboxes/:mid` | PATCH `{fromName?, dailyLimit?}` |
| POST | `/mailboxes/:mid/test` | Re-checks the saved mailbox with its stored password and records the result. `{mailbox, result}`. A paused mailbox stays paused |
| POST | `/mailboxes/:mid/pause`, `/resume` | Sets or clears the pause |
| PUT | `/mailboxes/:mid/credentials` | `{password}`. Checked against both servers first; only saved if it works |
| DELETE | `/mailboxes/:mid` | The saved password is erased at once; the row is kept (campaign history will point at it) |
| POST | `/mailboxes/:mid/send-test` | `campaign:write` (members and above). `{to, subject, body, leadId?}`: sends ONE real, labelled test email (`[Test] …`, header `X-NiansMail-Test: 1`, a footer saying it is a test) through that mailbox. Subject and body are templates rendered for a sample lead or the chosen lead; a variable with no value and no fallback, or an unknown variable, is refused (400) and nothing is sent. `to` may be the mailbox's own address or a member of this workspace; **any other address needs `confirmed: true`** (the person's statement that it is theirs or its owner agreed), else 400, and is limited to 3 an hour per address and 20 an hour per workspace (429). The footer says it is a test message from NiansMail. A paused mailbox is refused (409). 200 `{ok, to, subject, messageId?, message?, detail?}`; a send that fails at the mail server is `ok: false` with the reason, not an error status. Limits: 30 an hour per person, 60 an hour per mailbox (429) |

Mailbox: `{id, email, fromName, provider, status: connected|error|paused, statusMessage, dailyLimit, smtp:{host,port,security: ssl|starttls,username}, imap:{…}, lastCheckedAt, pausedAt, createdAt}`. `status` is `paused` if paused, else `connected` or `error` by the last check.

Everything that makes the API connect to a mail server (`test`, connect, re-check, replace password, `send-test`) also needs a **verified email address** (403 otherwise), is limited **per server-and-username across all users** (10 in 10 minutes, 429), and queues at most 8 outbound operations at once per API process (503 `Too many mail connections are being checked right now`). A workspace can have up to 25 mailboxes.

Outbound connection rules (the API opens connections to a server a user names): the host must resolve only to public addresses (all of its addresses are checked, and the connection goes to the checked address), ports must be standard mail ports (SMTP 25, 465, 587, 2525; IMAP 143, 993), the certificate must be trusted, and unencrypted connections are not offered. Check and connect calls are rate limited to 12 a minute per person and 60 an hour per workspace (429). `MAIL_DEV_RELAXED=1` lifts the address, port and certificate rules for local development only and is refused in production.

### Campaign drafts (`/workspaces/:id/campaigns`)
A saved draft of a sequence. **Nothing runs from a draft**: there is no launch, no scheduler and no enrolment yet (workflow engine, M5, and campaign launch, M6). Reading needs `campaign:read`; creating, saving and deleting need `campaign:write`.

| Method | Path | Notes |
|---|---|---|
| GET | `/campaigns` | Summaries, newest edit first: `{id, name, status, stepCount, emailCount, mailboxId, updatedAt}` |
| POST | `/campaigns` | `{name, steps?, settings?, trigger?, mailboxId?}` → 201 with the draft (`version` 1). `mailboxId` must be one of this workspace's mailboxes (400). Up to 200 campaigns per workspace |
| GET | `/campaigns/:cid` | The whole draft: `{id, name, status, steps, settings, trigger, mailboxId, version, createdAt, updatedAt}` |
| PUT | `/campaigns/:cid` | The same body **plus `version`** (the one you loaded). A save replaces the whole draft. If the stored version is newer, 409 and nothing changes, so two tabs cannot silently overwrite each other |
| DELETE | `/campaigns/:cid` | Soft delete |

`steps` is a tree: each step is `{id, type, config, filter?, yes?, no?}` with `type` one of email, wait, condition, filter, tag, field, webhook, notify, linkedin_task, whatsapp, sms, stop; `yes` and `no` are the two branches of a `condition`. Limits: 100 steps in total, branches 6 levels deep, unique step ids, 20,000 characters per field. Schemas: `packages/shared/src/campaigns.ts`. Message templates (`{{first_name|there}}`) are specified in `packages/shared/src/templates.ts`.

### Email templates (`/workspaces/:id/templates`)
A reusable subject and body with `{{variable|fallback}}` placeholders. Reading needs `campaign:read` (every role); creating, changing, deleting and adding starters need `campaign:write` (members and above).

| Method | Path | Notes |
|---|---|---|
| GET | `/templates` | The workspace's templates, newest edit first: `{id, name, category, subject, body, createdAt, updatedAt}` |
| POST | `/templates` | `{name (≤80), category, subject (≤300, one line), body (≤20,000)}` → 201. Names are unique ignoring case (409). Up to 300 per workspace. The body is stored exactly as written |
| POST | `/templates/starters` | `{ids: [...]}` copies starter templates (the library in `packages/shared/src/email-templates.ts`) into the workspace. 200 `{added: [...], skipped: [names]}`. A starter whose name is already taken is skipped, never overwritten; an unknown id is a 400 and nothing is added |
| GET / PUT / DELETE | `/templates/:tid` | PUT replaces name, category, subject and body. DELETE is a soft delete and frees the name |

A saved template is a starting point: using one in a campaign copies its text into the step, so editing or deleting the template later does not change campaigns that used it. Variables and fallbacks are specified in `packages/shared/src/templates.ts`; text in [square brackets] is a prompt to the author and the editor flags any that remain.

Access rule for `/workspaces/:id/*`: non-members, malformed ids and unknown workspaces all return the same 404 `Workspace not found.`; members lacking the permission get 403.

## Planned (by milestone) — see ARCHITECTURE §6
M2 is implemented (see above). API keys and idempotency keys are still planned.
M3 is implemented (see above).
M4 is partly implemented (SMTP and IMAP mailboxes, above). Still planned for M4: `/oauth/:provider/start|callback` (Google and Microsoft sign-in, which need app credentials), schedules, health scores.
M5/6 `/campaigns`, `/campaigns/:id/{start,pause,resume,cancel,duplicate,enroll}`, `/workflows/:id/{draft,publish,versions,validate}`, `/executions/:id/timeline`, `/templates`, `/inbox`.
Webhooks in: `/webhooks/:provider`. M8 `/analytics/*`. M9 `/billing/*`.

Each endpoint is documented here with request/response schemas when implemented; zod schemas in `packages/shared` are the contract.

### OAuth callback (not under a workspace)
| Method | Path | Notes |
|---|---|---|
| GET | `/oauth/:provider/callback` | Where Google or Microsoft sends the browser back: `?code&state` (or `?error`). A page load, so the answer is **302 to `<web origin>/oauth/done?r=<signed result>`** (or `?e=session` when there is no session), never JSON, with `Cache-Control: no-store`. The address carries no wording, email or mailbox id: only a signed value, bound to the person and valid for 5 minutes, that the page reads back with `GET /oauth/result`. Needs the person's session cookie; the signed `state` (10 minutes) must name that same person, the workspace and this provider, and the person must still have `mailbox:manage`. Then: code traded for tokens (PKCE verifier derived from the state's nonce), a refresh token and the mail scopes required, the address read from the ID token, both mail servers logged in to with the access token, and only then the mailbox saved (new, renewed or restored). The result's `message` is wording written by this app, never text from the provider. 30 an hour per person |
| GET | `/oauth/result?r=<signed result>` | Session required. Returns `{data: {status: connected|denied|failed, provider?, mailbox?, email?, message?}}` for a value this server signed for **this** person in the last 5 minutes; **404** for anything else (forged, edited, someone else's, expired, missing). This is what the sign-in window shows and tells the page that opened it |

### Channels (`/workspaces/:id/channels`)
WhatsApp and SMS accounts a workspace connects, one per channel. Reading needs `campaign:read` (every role); connecting, checking and removing need `integrations:manage` (admin, owner). **No response ever contains the Auth Token or API key**, and the Account SID is shown only as its last four characters. Nothing is sent through these yet.

| Method | Path | Notes |
|---|---|---|
| GET | `/channels` | `[{channel: whatsapp|sms, provider: myoperator|twilio, status: saved|connected|error, statusMessage, phoneNumber, accountHint, lastCheckedAt, createdAt}]` |
| PUT | `/channels/sms` | `{accountSid, authToken, phoneNumber}` (E.164). Verified email required. Checks Twilio first (account, then number) and saves only if both pass, else **400** with `details: {ok: false, message}` in plain words and nothing saved. Replaces an existing SMS connection. 12 a minute per person, 60 an hour per workspace, 10 per 10 minutes per Account SID across everyone |
| PUT | `/channels/whatsapp` | `{apiKey, companyId, phoneNumberId, wabaId}`. Checked with one read-only call to MyOperator (the phone numbers under the WABA): a refused login or an unknown phone number id is **400** and nothing is saved; an answer that was not expected is saved with `status: saved` and a message saying it is not confirmed |
| GET | `/channels/whatsapp/templates` | `campaign:write`. The approved templates on the connected MyOperator account: `[{name, language, category, bodyText}]`. 404 if WhatsApp is not connected, 409 if the connection needs attention, 503 if MyOperator cannot answer. 30 a minute per person |
| POST | `/channels/whatsapp/test` | `integrations:manage`, verified email. Sends **one real WhatsApp message**: `{countryCode, number, mode: template|text, templateName?, language?, variables?, message?, leadId?, confirmed: true}`. `variables` is one `name: value` per line; values and `message` are filled in like email templates, from a sample lead or `leadId`, and an unresolved variable is a 400 that sends nothing. `confirmed` must be true. 200 `{ok, messageId?, message?, code?}`: a refusal by MyOperator is `ok: false` in plain words (with its `CHAT_xxxx` code when it gave one). 3 an hour to one number, 10 attempts an hour per workspace, 30 an hour per person. The audit record names the channel and mode, never the number |
| POST | `/channels/:channel/check` | Re-checks a saved connection with its stored secret and records the result: `{connection, result: {ok, message}}`. 404 if not connected |
| DELETE | `/channels/:channel` | Deletes the connection and its encrypted secret at once. The provider account is untouched. 404 for an unknown channel or one not connected |

