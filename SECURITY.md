# SECURITY

## Model
- **AuthN:** argon2id passwords; opaque server sessions (hash stored), httpOnly+Secure+SameSite=Lax cookie; rotation on login/privilege change; idle + absolute expiry; revoke-all. Email verification and reset tokens are single-use, hashed, short-lived. Login/reset rate-limited, uniform responses (no user enumeration).
- **CSRF:** mutating requests require `X-CSRF-Token` matching a cookie-bound token; Origin check.
- **AuthZ:** workspace membership verified per request; permission matrix in `packages/shared`; `@RequirePermission`. Client workspace ids are never trusted. RLS backstop (D-004). Cross-tenant tests are mandatory in CI.
- **Secrets:** provider tokens/SMTP passwords encrypted AES-256-GCM (`ENCRYPTION_KEY` env, key-versioned for rotation), stored in separate tables, excluded from default selects, never serialized to API responses or logs. Frontend never sees them; no localStorage for tokens.
- **Input/output:** zod validation on every endpoint (shared with web); filter DSL depth/size limits and field whitelist; parametrized SQL only; HTML email bodies sanitized; CSV import guarded against formula injection on export (`=,+,-,@` prefix escaping) and size limits.
- **Webhooks:** inbound signature verification per provider (HMAC/JWT), replay window, dedupe key; outbound webhooks signed with per-endpoint secret.
- **Headers/transport:** helmet, strict CORS allow-list, HSTS in prod.
- **Audit:** append-only `audit_logs` for auth, role changes, credential changes, exports, deletions, API-key use.
- **Privacy/compliance:** consent records, suppression enforced at send time, unsubscribe header (RFC 8058 one-click) + footer, data export/deletion, retention policy, PII-minimal logs (pino redaction list: password, token, authorization, cookie, email bodies).
- **Abuse prevention:** no spam-filter evasion, no scraping, no prohibited LinkedIn automation; bounce/complaint thresholds auto-pause campaigns.
- **Supply chain:** lockfile, minimal deps, `pnpm audit` in CI.

## Operational requirements
Rotate `ENCRYPTION_KEY` via key_version re-encrypt job; daily DB backups with restore drill; Sentry DSN via env; secrets only in env/secret manager; `.env` git-ignored.

## Review gates
Security review (use security-review skill) before M2 release, M4 (credentials/OAuth), M6 (webhooks), M9 (prod).

## Implemented in M2 (verified by tests in `apps/api/src/**/*.test.ts` and `apps/web/src/lib/api.test.ts`)
argon2id (19 MiB, 2 passes); opaque session tokens, only their SHA-256 stored, new token every login, 30-day absolute and 14-day idle expiry; `HttpOnly; SameSite=Lax` cookie (`Secure` in production); per-session CSRF token checked by hash on every authenticated mutation plus an Origin allow-list; uniform login failure with a decoy hash for unknown accounts; forgot-password always 200 and does not wait on mail; single-use hashed verify/reset/invite tokens claimed atomically (`usedAt IS NULL`), reset revokes all sessions; tenant boundary in `MembershipGuard` (non-members get 404, malformed ids 404); role matrix enforced server-side; last-owner protection under a row lock so concurrent demotions cannot leave zero owners; invitations bind to the invited email, cannot grant owner, and need a verified inviter; names reject control characters (email subject injection); audit log for auth and membership events; client IP stated only by the web proxy with a shared secret; rate limits per IP, per IP+email, per email, and global ceilings on register/forgot; open-redirect-safe `next` parameter (control characters, backslashes and protocol-relative URLs refused); request logs carry no headers or query strings (invitation tokens); dev outbox needs `ENABLE_DEV_OUTBOX=1` and a development/test `NODE_ENV`, and `NODE_ENV` is required.
Independent review (M2): 11 findings, all fixed except the accepted items below. Regression tests exist for each; the owner-race tests were confirmed to fail when the fix is removed.
Accepted or open: rate limiter is per process (use a shared store before running more than one API instance); sign-up reveals taken emails (D-012); forgot-password still does two DB writes for existing accounts (small timing difference; move to a queue with the real mail transport); RLS not yet added; no real mail transport; no 2FA; in production, set `TRUSTED_PROXY_HOPS` to the real number of proxies in front of the web app.

## Implemented in M3 (leads)
- **Tenant isolation**: every lead, tag, list, segment, custom field, note, activity and import query is scoped by `workspace_id` taken from the verified membership, never from the request body. Cross-workspace tests cover reads, updates, bulk actions, merges, exports, imports and segment filters, and were confirmed to fail when the scoping is removed. Another workspace's lead, list or segment id returns 404.
- **Filter safety**: filters are JSON conditions validated against a field whitelist, an operator-per-type table, and size and depth limits, then compiled to parameterized SQL (values are never concatenated). Hostile values are tested as plain data; `%` and `_` in search text are literals. A parity suite keeps the SQL compiler and the in-memory evaluator in agreement.
- **CSV**: import is capped at 100,000 rows and 25 MB (client) with 500-row batches, and values are length-limited by schema; invalid rows are reported, not guessed at. Export prefixes cells that begin with `=`, `+`, `-` or `@` so spreadsheet software does not run them, streams the result, and is audited. Control characters are refused in the lead's text fields.
- **Roles**: viewers can read; members and above write; only admins and owners manage custom fields; export is its own permission. All enforced server-side (the UI hiding a button is a convenience, not the control).
- **Audit**: lead create and delete, merges, bulk actions, imports, exports and custom-field changes write audit entries with the actor and IP.
- Known limits: no row-level security yet (isolation is application-level, D-004), imports and exports are not rate-limited per user beyond request-level limits, uploaded CSV content is parsed in the browser and not scanned.
