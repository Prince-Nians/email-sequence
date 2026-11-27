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

Access rule for `/workspaces/:id/*`: non-members, malformed ids and unknown workspaces all return the same 404 `Workspace not found.`; members lacking the permission get 403.

## Planned (by milestone) — see ARCHITECTURE §6
M2 is implemented (see above). API keys and idempotency keys are still planned.
M3 is implemented (see above).
M4 `/mailboxes`, `/mailboxes/:id/test|reconnect|pause`, `/oauth/:provider/start|callback`.
M5/6 `/campaigns`, `/campaigns/:id/{start,pause,resume,cancel,duplicate,enroll}`, `/workflows/:id/{draft,publish,versions,validate}`, `/executions/:id/timeline`, `/templates`, `/inbox`.
Webhooks in: `/webhooks/:provider`. M8 `/analytics/*`. M9 `/billing/*`.

Each endpoint is documented here with request/response schemas when implemented; zod schemas in `packages/shared` are the contract.
