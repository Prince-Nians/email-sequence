# PRD — NiansMail

## 1. Vision
One product where a non-technical user can create a multichannel outreach campaign in minutes, and an advanced team can trust it to execute reliably and compliantly at scale. References (function/UX only): Reply.io, Instantly.ai, Apollo.io, Zapmail.ai (primary visual). Own brand and assets.

## 2. Personas
- **Solo founder / SDR** — wants launch in <15 minutes.
- **Sales team lead** — multiple mailboxes, team, reporting, ownership.
- **Agency** — many workspaces, client isolation.
- **Admin** — security, billing, compliance.

## 3. Navigation (final)
Sidebar: **Dashboard · Campaigns · Leads (Leads, Lists, Segments) · Inbox · Mailboxes (Accounts, Warm-up) · Analytics · Integrations**. Bottom: Settings (Profile, Workspace, Team & roles, Sending schedules, Domains, Notifications, Security, API keys, Webhooks, Billing, Privacy & consent, Audit log), Help. Workspace switcher top-left; global search/command palette (⌘K) top.
Sequence Builder is **not** a top-level item: it is the *Sequence* tab inside a Campaign (tabs: Overview · Sequence · Leads · Activity · Analytics · Settings) — mirrors the Apollo sequence page (Editor/Contacts/Activity/Health/Report/Settings) in the supplied screenshots.

## 4. Screenshot analysis (docs/references)
| Screenshot | Module | Layout | Takeaways for us |
|---|---|---|---|
| apollo-sequence-editor-1 | Campaign → Sequence editor | Slim icon rail, global search top bar, breadcrumb + title, tab bar, vertical stack of step cards linked by arrows, timing "pills" between steps (editable via pencil), "Add a step" at bottom, Save changes, Activate toggle, Add Contacts primary | Vertical card list with **delay pills between steps**; step header shows type+timing; per-step enable toggle; "N steps / Expand steps" density control |
| apollo-sequence-editor-2 | Step editor (expanded email) | Card expands in place; tabs per A/B variant ("Test A", "Add test"); modes Assisted/Prompt/Template; right pane **live preview for a chosen contact** with desktop/mobile toggle; "Send me a test mail" | In-place expansion, **A/B variants**, template mode, preview-as-contact, test send. AI-assisted drafting is out of MVP (flagged later) |
Zapmail/Reply/Instantly screenshots were **not supplied** in the folder; visual direction for those follows the brief's description (see DESIGN_SYSTEM.md) and must be reconciled when provided.

## 5. MVP scope (v1.0)
In: auth, workspaces, team/roles, onboarding, dashboard (real data), leads (CSV import/export, filters, tags, custom fields, segments, dedupe), mailboxes (Gmail, Microsoft, SMTP/IMAP; limits, schedules, health), campaigns with visual sequence builder + durable engine (email, wait, condition, tags/fields, webhook, notify, manual task, stop/end), templates/composer with variables+fallbacks, reply/bounce/unsubscribe processing, suppression, unified email inbox, analytics with provenance labels, settings, audit, notifications, API keys/webhooks, billing skeleton with centralized entitlements.
Later: warm-up (provider decision), WhatsApp, SMS, LinkedIn manual-task channel, enrichment providers, CRM/calendar integrations, A/B split node, AI drafting, loops/sub-flows, Stripe live billing.

## 6. Core business rules (assumptions flagged in DECISIONS.md)
1. Suppression/unsub/bounce/complaint checked at *send time*; unsubscribe is workspace-wide.
2. Reply stops the lead's sequence by default (setting per campaign).
3. Hard bounce → suppress + stop; soft bounce → retry policy then stop after N.
4. One lead can be active in one campaign at a time by default; re-enrolment gated by setting.
5. Never send an email with unresolved variables; fallbacks required or send is blocked and surfaced.
6. Daily caps per mailbox and per campaign; sending only in configured windows/timezone.
7. Metrics carry provenance: provider-confirmed / tracked / estimated.
8. Consent per channel is required for WhatsApp/SMS; LinkedIn = human tasks only.

## 7. Non-functional
Tenant isolation, encrypted secrets, WCAG 2.1 AA, p95 API < 300 ms for list endpoints at 1M leads/workspace, engine recoverable after crash, full audit trail.

## 8. Risks
Provider policy/API limits; deliverability expectations; correctness of concurrency in engine; compliance variance by country; scope size → mitigated by milestones with tests as gates.
