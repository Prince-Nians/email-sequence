# INTEGRATIONS

Rule: **nothing is "working" until tested with real credentials.** Status column is the source of truth.

| Provider | Purpose | Interface | Auth | Status |
|---|---|---|---|---|
| Mock mail | Dev/test of engine | `MailProvider` | none | planned M4 — UI labels it "Development only" |
| Gmail / Google Workspace | send, read replies, bounces | `MailProvider` via Gmail API | OAuth2 (scopes: gmail.send, gmail.readonly/modify — minimal; Google verification required for restricted scopes) | planned M4, **needs client id/secret** |
| Microsoft 365 | same | Graph API | OAuth2 (Mail.Send, Mail.ReadWrite offline_access) | planned M4, **needs app registration** |
| SMTP/IMAP | custom domains, and Gmail / Outlook / Yahoo / Zoho with an app password | nodemailer (SMTP check) / imapflow (IMAP check) | encrypted user/pass or app password | **connect, check, pause and remove implemented** and tested against local SMTP and IMAP test servers (not against Gmail or any real provider: no real credentials were used). Sending and reading replies arrive with M6. **Render's free plan blocks outbound SMTP ports 25, 465 and 587**, so on it a mailbox that uses those ports cannot be connected (see DEPLOYMENT.md) |
| WhatsApp Business Platform | template + session messages | `ChannelAdapter` | Cloud API token, webhook verify token | M7; opt-in + approved templates mandatory |
| Twilio (SMS) | SMS, STOP handling | `ChannelAdapter` | account SID/token | M7 |
| LinkedIn | manual tasks only | `ChannelAdapter` (task) | none | M7; no automation |
| Stripe | billing | `BillingProvider` | secret + webhook secret | M9 |
| SMTP mail (any provider) | verification, reset, invitation emails | `Mailer` (`SmtpMailer`, nodemailer) | SMTP user/password | implemented and unit-tested; **not yet tested against a live provider** |
| Sentry | errors | SDK | DSN env | M1 hook (optional) |
| Enrichment | company/email verify | `EnrichmentProvider` | per provider | later |

Per-integration checklist: connection mgmt, encrypted creds, test-connection, health status, retry + rate-limit handling, webhook verification, event normalization into `events`, logs, revoke/disconnect.

Provider limits are **configuration, not assumptions**: defaults for daily send caps are conservative and editable; documented provider quotas are cited in code comments at implementation time after verifying official docs (Context7/web).
