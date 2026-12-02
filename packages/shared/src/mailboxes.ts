import { z } from 'zod';
import { CONTROL_CHARS_MESSAGE, emailSchema, noControlChars } from './auth';

/**
 * Contract for connecting a mailbox. `smtp_imap` is any mail account reachable over SMTP (sending) and IMAP (reading
 * replies) with a password: Gmail and Outlook with an app password, Yahoo, Zoho and custom domains. `google` and
 * `microsoft` are accounts signed in through the provider (OAuth): the same servers, with an access token in place of a
 * password. They work only on a server where the app's Google or Microsoft credentials have been added.
 */
export const MAILBOX_PROVIDERS = ['smtp_imap', 'google', 'microsoft'] as const;
export type MailboxProvider = (typeof MAILBOX_PROVIDERS)[number];

/** The providers that sign in with OAuth, and what a person calls them. */
export const OAUTH_PROVIDERS = ['google', 'microsoft'] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];
export const OAUTH_PROVIDER_LABEL: Record<OAuthProvider, string> = { google: 'Google', microsoft: 'Microsoft' };
export const isOAuthProvider = (p: string): p is OAuthProvider => (OAUTH_PROVIDERS as readonly string[]).includes(p);

/** Which sign-in providers this server has credentials for. The buttons are only usable for the ones that are true. */
export type OAuthAvailability = Record<OAuthProvider, boolean>;

/**
 * Where the sign-in window ends up. The API sends the browser to /oauth/done with these query parameters; that page tells
 * the window that opened it, then closes. `message` is wording written by this app, never text from the provider.
 */
export const OAUTH_RESULT_STATUSES = ['connected', 'denied', 'failed'] as const;
export type OAuthResultStatus = (typeof OAUTH_RESULT_STATUSES)[number];
export interface OAuthResult { status: OAuthResultStatus; provider?: OAuthProvider; mailbox?: string; email?: string; message?: string }

/** `connected` = the last connection check passed. `error` = it failed (see statusMessage). `paused` = a person stopped it. */
export const MAILBOX_STATUSES = ['connected', 'error', 'paused'] as const;
export type MailboxStatus = (typeof MAILBOX_STATUSES)[number];

/** `ssl` = encrypted from the first byte (usually port 465 / 993). `starttls` = upgrades the connection (587 / 143). Unencrypted connections are not offered: they would send the password in the clear. */
export const MAIL_SECURITIES = ['ssl', 'starttls'] as const;
export type MailSecurity = (typeof MAIL_SECURITIES)[number];

export const SMTP_PORTS = [25, 465, 587, 2525] as const;
export const IMAP_PORTS = [143, 993] as const;

export const DEFAULT_DAILY_LIMIT = 30;
export const MAX_MAILBOXES_PER_WORKSPACE = 25;
export const MAX_DAILY_LIMIT = 500;

const hostSchema = z.string({ required_error: 'Enter the server address.' }).trim().toLowerCase()
  .min(1, 'Enter the server address.').max(253, 'That server address is too long.')
  .regex(/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/, 'Enter just the server name, like smtp.gmail.com, without https:// or a path.');
const portSchema = z.coerce.number({ invalid_type_error: 'Enter a port number.' }).int('Enter a whole port number.').min(1, 'Enter a port from 1 to 65535.').max(65535, 'Enter a port from 1 to 65535.');
const securitySchema = z.enum(MAIL_SECURITIES, { errorMap: () => ({ message: 'Choose SSL/TLS or STARTTLS.' }) });
const usernameSchema = z.string().trim().min(1, 'Enter the username.').max(254, 'That username is too long.').regex(noControlChars, CONTROL_CHARS_MESSAGE);
/** Not trimmed: a password may legitimately start or end with a space. App passwords are often pasted with spaces in them, which providers accept. */
export const mailboxPasswordSchema = z.string({ required_error: 'Enter the password.' }).min(1, 'Enter the password.').max(512, 'That password is too long.').regex(noControlChars, CONTROL_CHARS_MESSAGE);

export const mailServerSchema = z.object({
  host: hostSchema,
  port: portSchema,
  security: securitySchema,
  /** Defaults to the mailbox's email address, which is what nearly every provider uses. */
  username: usernameSchema.optional(),
});
export type MailServerInput = z.infer<typeof mailServerSchema>;

export const mailboxConnectionSchema = z.object({
  email: emailSchema,
  password: mailboxPasswordSchema,
  smtp: mailServerSchema,
  imap: mailServerSchema,
});
export type MailboxConnectionInput = z.infer<typeof mailboxConnectionSchema>;

const fromNameSchema = z.string().trim().max(100, 'Use 100 characters or fewer.').regex(noControlChars, CONTROL_CHARS_MESSAGE);
const dailyLimitSchema = z.coerce.number({ invalid_type_error: 'Enter a number.' }).int('Enter a whole number.').min(1, 'Set a limit of at least 1 email a day.').max(MAX_DAILY_LIMIT, `A single mailbox can send at most ${MAX_DAILY_LIMIT} emails a day here. Add more mailboxes to send more.`);

export const connectMailboxSchema = mailboxConnectionSchema.extend({
  fromName: fromNameSchema.optional(),
  dailyLimit: dailyLimitSchema.default(DEFAULT_DAILY_LIMIT),
});
export type ConnectMailboxInput = z.infer<typeof connectMailboxSchema>;

export const updateMailboxSchema = z.object({ fromName: fromNameSchema.nullable().optional(), dailyLimit: dailyLimitSchema.optional() })
  .refine((v) => v.fromName !== undefined || v.dailyLimit !== undefined, { message: 'Nothing to change.' });
export type UpdateMailboxInput = z.infer<typeof updateMailboxSchema>;

/** Replacing the password (for example after you changed it with your provider). The servers stay as they are. */
export const mailboxCredentialsSchema = z.object({ password: mailboxPasswordSchema });
export type MailboxCredentialsInput = z.infer<typeof mailboxCredentialsSchema>;

/** One test email through a mailbox. Subject and body are templates ({{first_name|there}}), rendered for a sample lead or a chosen real one. */
export const sendTestSchema = z.object({
  to: emailSchema,
  subject: z.string({ required_error: 'Enter a subject.' }).trim().min(1, 'Enter a subject.').max(300, 'Use 300 characters or fewer.').regex(noControlChars, CONTROL_CHARS_MESSAGE),
  body: z.string({ required_error: 'Write the email body.' }).min(1, 'Write the email body.').max(20_000, 'Use 20,000 characters or fewer.').refine((v) => !v.includes('\u0000'), CONTROL_CHARS_MESSAGE),
  leadId: z.string().uuid().optional(),
  /** Needed to send to an address that is not the mailbox's own or a teammate's: the person confirms it is theirs or that its owner agreed. */
  confirmed: z.boolean().optional(),
});
export type SendTestInput = z.infer<typeof sendTestSchema>;
export interface SendTestResult { ok: boolean; to: string; subject: string; messageId?: string; message?: string; detail?: string }

export interface MailServerDto { host: string; port: number; security: MailSecurity; username: string }

/** What the API returns about a mailbox. It never contains the password or anything derived from it. */
export interface MailboxDto {
  id: string;
  email: string;
  fromName: string | null;
  provider: MailboxProvider;
  status: MailboxStatus;
  /** Plain-language reason when status is `error`; the last check's note otherwise. */
  statusMessage: string | null;
  dailyLimit: number;
  smtp: MailServerDto;
  imap: MailServerDto;
  lastCheckedAt: string | null;
  pausedAt: string | null;
  createdAt: string;
}

export interface ProtocolCheck { ok: boolean; /** Short, user-facing. Present when ok is false. */ message?: string; /** Sanitised server reply, to help diagnose. */ detail?: string }
export interface MailboxCheckResult { smtp: ProtocolCheck; imap: ProtocolCheck; ok: boolean }

/** One place decides what a mailbox's status is, so the API and the screen cannot disagree. */
export function mailboxStatus(m: { pausedAt: string | Date | null; lastCheckOk: boolean }): MailboxStatus {
  if (m.pausedAt) return 'paused';
  return m.lastCheckOk ? 'connected' : 'error';
}

export interface ProviderPreset {
  id: string;
  label: string;
  /** Domains whose email addresses this preset should be suggested for. */
  domains: string[];
  smtp: { host: string; port: number; security: MailSecurity };
  imap: { host: string; port: number; security: MailSecurity };
  /** What to tell the person before they paste a password. */
  passwordHelp: string;
}

/** Server settings people should not have to look up. These are the providers' long-standing public settings; confirm them against each provider's help pages when they change, and the connection check will tell a person if one is wrong. */
export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'gmail', label: 'Gmail or Google Workspace', domains: ['gmail.com', 'googlemail.com'],
    smtp: { host: 'smtp.gmail.com', port: 465, security: 'ssl' }, imap: { host: 'imap.gmail.com', port: 993, security: 'ssl' },
    passwordHelp: 'Use an app password, not your Google password. Turn on 2-Step Verification, then create an app password in your Google account security settings. Workspace admins can block app passwords.',
  },
  {
    id: 'outlook', label: 'Outlook, Hotmail or Microsoft 365', domains: ['outlook.com', 'hotmail.com', 'live.com', 'msn.com'],
    smtp: { host: 'smtp-mail.outlook.com', port: 587, security: 'starttls' }, imap: { host: 'outlook.office365.com', port: 993, security: 'ssl' },
    passwordHelp: 'Personal Outlook accounts need an app password (turn on two-step verification first). Many Microsoft 365 work accounts have password sign-in for mail switched off by the administrator; if the check fails with a login error, that is usually why, and Microsoft sign-in is needed instead.',
  },
  {
    id: 'yahoo', label: 'Yahoo Mail', domains: ['yahoo.com', 'ymail.com'],
    smtp: { host: 'smtp.mail.yahoo.com', port: 465, security: 'ssl' }, imap: { host: 'imap.mail.yahoo.com', port: 993, security: 'ssl' },
    passwordHelp: 'Use an app password generated in your Yahoo account security settings.',
  },
  {
    id: 'zoho', label: 'Zoho Mail', domains: ['zoho.com', 'zohomail.com'],
    smtp: { host: 'smtp.zoho.com', port: 465, security: 'ssl' }, imap: { host: 'imap.zoho.com', port: 993, security: 'ssl' },
    passwordHelp: 'If two-factor authentication is on, create an app-specific password in your Zoho account. Accounts in other Zoho regions use a different server name (for example smtp.zoho.eu).',
  },
  {
    id: 'custom', label: 'Another provider (your own domain)', domains: [],
    smtp: { host: '', port: 587, security: 'starttls' }, imap: { host: '', port: 993, security: 'ssl' },
    passwordHelp: 'Use the password or app password your email provider gives you for SMTP and IMAP. Your provider or hosting control panel lists the server names and ports.',
  },
];

/** Which preset fits an address, or the custom one. */
export function presetForEmail(email: string): ProviderPreset {
  const domain = email.trim().toLowerCase().split('@')[1] ?? '';
  return PROVIDER_PRESETS.find((p) => p.domains.includes(domain)) ?? PROVIDER_PRESETS[PROVIDER_PRESETS.length - 1]!;
}
