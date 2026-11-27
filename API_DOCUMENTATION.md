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

Access rule for `/workspaces/:id/*`: non-members, malformed ids and unknown workspaces all return the same 404 `Workspace not found.`; members lacking the permission get 403.

## Planned (by milestone) — see ARCHITECTURE §6
M2 is implemented (see above). API keys and idempotency keys are still planned.
M3 `/leads`, `/leads/:id`, `/leads/bulk`, `/imports`, `/segments`, `/tags`, `/custom-fields`.
M4 `/mailboxes`, `/mailboxes/:id/test|reconnect|pause`, `/oauth/:provider/start|callback`.
M5/6 `/campaigns`, `/campaigns/:id/{start,pause,resume,cancel,duplicate,enroll}`, `/workflows/:id/{draft,publish,versions,validate}`, `/executions/:id/timeline`, `/templates`, `/inbox`.
Webhooks in: `/webhooks/:provider`. M8 `/analytics/*`. M9 `/billing/*`.

Each endpoint is documented here with request/response schemas when implemented; zod schemas in `packages/shared` are the contract.
