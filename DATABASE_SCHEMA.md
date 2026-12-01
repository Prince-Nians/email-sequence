# DATABASE_SCHEMA

PostgreSQL 16, Prisma 6 (`apps/api/prisma/schema.prisma` is the source of truth for implemented tables). Conventions: `id` = UUID (v7-style, app generated or `gen_random_uuid()`), `created_at/updated_at timestamptz`, all tenant tables carry `workspace_id NOT NULL` + composite indexes starting with it, soft delete (`deleted_at`) only for leads, campaigns, templates, mailboxes; high-volume logs are partition/retention candidates.

Legend: ✅ implemented in migration, 🔜 planned (milestone).

## Identity & tenancy
| Table | Key columns / constraints |
|---|---|
| ✅ `users` | id, email (UNIQUE lower), password_hash, name, email_verified_at, last_login_at, disabled_at |
| ✅ `sessions` | id, user_id FK, token_hash UNIQUE (SHA-256 of the cookie token), csrf_hash, expires_at, last_seen_at, ip, user_agent, revoked_at, active_workspace_id |
| ✅ `workspaces` | id, name, slug UNIQUE, timezone, onboarding JSON (profile answers, never used for authorization), created_by |
| ✅ `workspace_members` | (workspace_id,user_id) UNIQUE, role ENUM(owner,admin,member,viewer); ≥1 owner enforced in service + trigger (🔜) |
| ✅ `invitations` | workspace_id, email, role, token_hash UNIQUE, expires_at, accepted_at, revoked_at, invited_by |
| ✅ `email_verification_tokens`, `password_reset_tokens` | token_hash UNIQUE, expires_at, used_at |
| ✅ `audit_logs` | workspace_id, actor_user_id, action, target_type, target_id, metadata JSON, ip, created_at — append-only |
| 🔜 `notifications`, `activity_logs`, `api_keys`, `idempotency_keys` | M2 |

## Leads (M3) — ✅ implemented (migrations `m3_leads`, `m3_sql_functions`)
| Table | Key columns / constraints |
|---|---|
| ✅ `leads` | workspace_id, email (lower-cased), first/last name, company, job_title, phone, website, linkedin_url, country, location, industry, company_size, status ENUM(new, contacted, replied, interested, not_interested, bounced, unsubscribed, do_not_contact), source, owner_id, `custom_fields` JSONB, last_activity_at, deleted_at. **UNIQUE (workspace_id, email)** across deleted rows too: re-adding a deleted email restores the row (so history and ids survive). Indexes: (workspace_id, created_at DESC, id) for keyset paging, (workspace_id, status), (workspace_id, owner_id), GIN trigram on email / company / first_name / last_name, GIN on custom_fields |
| ✅ `tags`, `lead_tags` | tag name unique per workspace, matched ignoring case in the service |
| ✅ `lists`, `list_leads` | fixed groups; name unique per workspace (service also rejects case-only differences) |
| ✅ `segments` | name, `filter` JSON (shared condition DSL, validated on write) |
| ✅ `custom_field_defs` | key (`^[a-z][a-z0-9_]{0,39}$`), label, type text/number/date/boolean; UNIQUE (workspace_id, key) |
| ✅ `lead_notes`, `lead_activities` | notes with author; timeline entries (created, restored, imported, status_changed, updated, note_added, tags_changed, merged) with JSON detail |
| ✅ `lead_imports` | filename, status, total_rows, processed / created / updated / skipped / invalid counters, `last_batch` (batches are applied in order and a repeated batch index is ignored, which makes retries safe), options JSON, `errors` JSON (per-row messages with the file's row number) |
| 🔜 `lead_consents`, `enrichment_records` | consent records arrive with sending (M6); enrichment is later |

SQL helpers `nm_safe_timestamptz(text)` and `nm_safe_numeric(text)` let the filter compiler compare typed custom values without a bad stored value failing the whole query. Extension: `pg_trgm`.

## Mailboxes & sending (M4/M6)
**Implemented (M4, first step):** ✅ `mailboxes` (workspace_id, provider ENUM `smtp_imap` | `google` | `microsoft` (the last two added 2026-12-01 by an additive migration; they mean signed in with OAuth), email lower-case with UNIQUE (workspace_id, email) across deleted rows so re-adding restores the row, from_name, daily_limit default 30, smtp_host/port/security/username, imap_host/port/security/username, last_check_ok / last_check_message / last_checked_at, paused_at, created_by, deleted_at) and ✅ `mailbox_credentials` (mailbox_id PK, ciphertext, iv, key_version; the encrypted JSON is `{password}` for `smtp_imap` and `{refreshToken}` for `google` and `microsoft`; AES-256-GCM with the workspace and mailbox ids as authenticated data; erased when the mailbox is removed; never selected by default). Planned columns below (tz, schedule, cooldown, health score) and the other tables arrive with their features.

`mailboxes`(provider ENUM, email, status ENUM, daily_limit, tz, schedule JSON, cooldown_until, health_score), `mailbox_credentials`(ciphertext, iv, key_version — separate table, never selected by default), `mailbox_health_events`, `email_templates`, `signatures`, `email_messages`(execution_id, node_id, idempotency_key UNIQUE, status state machine QUEUED→SENDING→SENT|FAILED|UNKNOWN, provider_message_id, thread_id, rfc822_message_id), `message_events`(delivered/open/click/bounce/complaint, dedupe_key UNIQUE), `tracking_links`.

✅ `email_templates` (workspace_id, name unique ignoring case among live rows (checked in the service), category, subject, body, created_by, deleted_at): reusable subject and body with `{{variable|fallback}}` placeholders. Campaign steps copy a template's text; they do not reference it.

## Campaigns & workflows (M5/M6)
**Implemented (M6, first step):** ✅ `campaigns` as a saved *draft* only: workspace_id, name, status ENUM (draft, scheduled, active, paused, completed, cancelled, archived; only `draft` is used), `steps` JSONB (the sequence tree), `settings` JSONB (schedule and limits), `trigger` JSONB (what starts it and the entry filter), mailbox_id (FK, set null if the mailbox row is deleted), `version` (optimistic concurrency: a save names the version it loaded), created_by, deleted_at. The `workflows`, `workflow_versions`, executions and scheduler tables below are still design only; publishing will compile a draft into a workflow version (D-022).

`campaigns`(status ENUM draft,scheduled,active,paused,completed,cancelled,archived; settings JSON; workflow_id), `campaign_mailboxes`, `campaign_leads`, `workflows`, `workflow_versions`(version int, graph JSON, status draft|published, UNIQUE(workflow_id,version)), `workflow_nodes`/`workflow_edges` (derived per published version), `workflow_executions`(UNIQUE(campaign_id,lead_id) unless re-enrol allowed; status; current_node_id; node_seq; version_lock; stop_reason), `workflow_execution_steps`, `scheduled_actions`(execution_id, node_seq, type, run_at, status PENDING|CLAIMED|DONE|SUPERSEDED|CANCELLED|FAILED, lease_until, attempts, UNIQUE(execution_id,node_seq,type); index (status,run_at)), `event_subscriptions`, `events`(outbox, dedupe_key UNIQUE, processed_at).

## Deliverability & suppression (M6)
`suppressions`(workspace_id, scope ENUM workspace|campaign|global, kind email|domain|phone, value_normalized, reason ENUM unsubscribe|hard_bounce|complaint|manual|invalid, UNIQUE(workspace_id,scope,kind,value)), `bounce_events`(category, provider_code, raw_ref), `unsubscribe_events`.

## Conversations (M6/M7)
`conversations`(lead_id, channel, status, assignee_id, last_message_at, unread), `conversation_messages`(direction, body, provider ids, internal_note bool).

## Integrations, webhooks, billing (M7–M9)
`integrations`, `integration_credentials`, `webhook_endpoints` (outgoing, signing secret encrypted), `webhook_events` (incoming raw, signature_verified, dedupe), `plans`, `subscriptions`, `usage_records`, `entitlement_overrides`.

## Integrity rules enforced in DB
UNIQUEs listed above; FK `ON DELETE RESTRICT` for tenant roots, `CASCADE` only for pure children; CHECK constraints on execution state combos; partial unique indexes for soft-deleted rows; RLS policies (D-004) on tenant tables.

## Retention
`message_events`, `workflow_execution_steps`, `audit_logs`, `events`: monthly partitions + configurable retention per workspace (default 24 months, audit 36). Personal data deletion (GDPR/DPDP) = anonymize lead + keep suppression hash.

## Channel connections (WhatsApp and SMS, 2026-12-01)
✅ `channel_connections` (workspace_id, channel ENUM `whatsapp` | `sms`, provider ENUM `myoperator` | `twilio`, config JSONB (not secret: Twilio `{accountSid, phoneNumber}`, MyOperator `{companyId, phoneNumberId, wabaId}`), last_check_ok (null = never checked, which is always the case for MyOperator today), last_check_message, last_checked_at, created_by; UNIQUE (workspace_id, channel), so one connection per channel; deleted for real on removal) and ✅ `channel_credentials` (connection_id PK, ciphertext, iv, key_version; the encrypted JSON is `{authToken}` or `{apiKey}`; AES-256-GCM with `channel:<workspace>:<connection>` as authenticated data; cascades with the connection). Migration `channel_connections` is additive.

