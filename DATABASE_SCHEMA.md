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

## Leads (M3)
`leads`(workspace_id, email lower, UNIQUE(workspace_id,email) where deleted_at null, names, company, title, phone, website, linkedin_url, country, location, industry, company_size, status ENUM, source, owner_id, custom JSONB, search tsvector, last_activity_at), `tags`, `lead_tags`, `custom_field_defs`, `lists`, `list_leads`, `segments`(filter JSON), `lead_notes`, `lead_consents`(channel, basis, source, ts, evidence), `lead_imports`(+rows/errors), `enrichment_records`(provider, field, value, confidence, fetched_at). Indexes: GIN on custom, trigram on name/company/email, btree (workspace_id,status,created_at).

## Mailboxes & sending (M4/M6)
`mailboxes`(provider ENUM, email, status ENUM, daily_limit, tz, schedule JSON, cooldown_until, health_score), `mailbox_credentials`(ciphertext, iv, key_version — separate table, never selected by default), `mailbox_health_events`, `email_templates`, `signatures`, `email_messages`(execution_id, node_id, idempotency_key UNIQUE, status state machine QUEUED→SENDING→SENT|FAILED|UNKNOWN, provider_message_id, thread_id, rfc822_message_id), `message_events`(delivered/open/click/bounce/complaint, dedupe_key UNIQUE), `tracking_links`.

## Campaigns & workflows (M5/M6)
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
