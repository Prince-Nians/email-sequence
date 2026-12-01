import { z } from 'zod';
import { CONTROL_CHARS_MESSAGE, noControlChars } from './auth';

/**
 * WhatsApp and SMS accounts a workspace connects (each workspace brings its own; none is shared). One connection per channel
 * for now. The secret part (an API key, an auth token) is stored encrypted and is never returned by the API.
 */
export const CONNECTION_CHANNELS = ['whatsapp', 'sms'] as const;
export type ConnectionChannel = (typeof CONNECTION_CHANNELS)[number];
export const isConnectionChannel = (v: string): v is ConnectionChannel => (CONNECTION_CHANNELS as readonly string[]).includes(v);

export const CONNECTION_PROVIDERS = ['myoperator', 'twilio'] as const;
export type ConnectionProvider = (typeof CONNECTION_PROVIDERS)[number];
/** Which provider serves each channel today. */
export const PROVIDER_FOR: Record<ConnectionChannel, ConnectionProvider> = { whatsapp: 'myoperator', sms: 'twilio' };
export const PROVIDER_LABEL: Record<ConnectionProvider, string> = { myoperator: 'MyOperator', twilio: 'Twilio' };

/**
 * `saved` = stored, but nothing could confirm it works (MyOperator: this app does not yet know its check call).
 * `connected` = the last check with the provider passed. `error` = it failed (see statusMessage).
 */
export const CONNECTION_STATUSES = ['saved', 'connected', 'error'] as const;
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];

/** A phone number as the providers want it: a plus, a country code and digits (E.164). Spaces, dashes and brackets typed by a person are removed first. */
export const e164Schema = z.string({ required_error: 'Enter the phone number.' })
  .trim()
  .transform((v) => v.replace(/[\s().-]/g, ''))
  .pipe(z.string().regex(/^\+[1-9]\d{6,14}$/, 'Enter the number with its country code, like +15551234567.'));

const secret = (what: string, min: number, max: number) => z.string({ required_error: `Enter the ${what}.` }).trim()
  .min(min, `That ${what} looks too short. Copy it again.`).max(max, `That ${what} is too long.`).regex(noControlChars, CONTROL_CHARS_MESSAGE).regex(/^\S+$/, `The ${what} has no spaces. Copy it again.`);
const identifier = (what: string, pattern: RegExp, hint: string) => z.string({ required_error: `Enter the ${what}.` }).trim().regex(pattern, hint);

/** Twilio: the Account SID starts with AC and has 32 hex characters; the Auth Token is 32 hex characters. */
export const twilioConnectSchema = z.object({
  accountSid: identifier('Account SID', /^AC[0-9a-fA-F]{32}$/, 'The Account SID starts with AC and is 34 characters long. Copy it from the Twilio console.'),
  authToken: z.string({ required_error: 'Enter the Auth Token.' }).trim().regex(/^[0-9a-fA-F]{32}$/, 'The Auth Token is 32 letters and digits. Copy it from the Twilio console.'),
  phoneNumber: e164Schema,
});
export type TwilioConnectInput = z.infer<typeof twilioConnectSchema>;

/** MyOperator WhatsApp: an API key, the company id, and the phone number and WhatsApp Business Account ids shown in its panel. */
export const myoperatorConnectSchema = z.object({
  apiKey: secret('API key', 16, 200),
  companyId: identifier('company id', /^[A-Za-z0-9_-]{4,64}$/, 'The company id is letters and digits only. Copy it from the MyOperator panel.'),
  phoneNumberId: identifier('phone number id', /^\d{5,32}$/, 'The phone number id is digits only. Copy it from the MyOperator panel.'),
  wabaId: identifier('WABA id', /^\d{5,32}$/, 'The WABA id is digits only. Copy it from the MyOperator panel.'),
});
export type MyOperatorConnectInput = z.infer<typeof myoperatorConnectSchema>;

/** What the API returns about a connection. The secret part is never in it, and account ids are shown only in part. */
export interface ChannelConnectionDto {
  channel: ConnectionChannel;
  provider: ConnectionProvider;
  status: ConnectionStatus;
  statusMessage: string | null;
  /** Twilio: the number messages go out from. */
  phoneNumber: string | null;
  /** Identifiers with the middle hidden, for recognising the account: `AC…c0de`, `…cdef`. */
  accountHint: string | null;
  lastCheckedAt: string | null;
  createdAt: string;
}

/** Hides all but the end of an identifier, so a person can recognise the account without the screen carrying it whole. */
export function hintOf(id: string, prefix = ''): string {
  return `${prefix}…${id.slice(-4)}`;
}

// ---- WhatsApp test messages (MyOperator) ----

/** Template variables as typed in a campaign step: one `name: value` per line. Values may use {{first_name|there}}. */
export const MAX_TEMPLATE_VARIABLES = 10;
export function parseTemplateVariables(text: string | undefined): { vars: Record<string, string>; problems: string[] } {
  const vars: Record<string, string> = {};
  const problems: string[] = [];
  for (const raw of (text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^([A-Za-z0-9_]{1,40})\s*[:=]\s*(.*)$/.exec(line);
    if (!m) { problems.push(`"${line.slice(0, 30)}" is not a variable. Write each as name: value.`); continue; }
    const [, name, value] = m as unknown as [string, string, string];
    if (name in vars) { problems.push(`The variable ${name} is listed twice.`); continue; }
    if (value.length > 500) { problems.push(`The value of ${name} is too long.`); continue; }
    vars[name] = value.trim();
  }
  if (Object.keys(vars).length > MAX_TEMPLATE_VARIABLES) problems.push(`Use ${MAX_TEMPLATE_VARIABLES} variables or fewer.`);
  return { vars, problems };
}

/**
 * One WhatsApp test message to one number. WhatsApp lets a business start a conversation only with a template it has approved;
 * plain text works only inside the 24 hours after the person last wrote to the business. `confirmed` is the person's statement
 * that the number is theirs, or belongs to someone who agreed to get a test.
 */
export const whatsappTestSchema = z.object({
  countryCode: z.string({ required_error: 'Enter the country code.' }).trim().regex(/^\d{1,3}$/, 'Enter the country code without the plus, like 91.'),
  number: z.string({ required_error: 'Enter the phone number.' }).trim().transform((v) => v.replace(/[\s().-]/g, '')).pipe(z.string().regex(/^\d{4,14}$/, 'Enter the number without the country code, like 7011069829.')),
  mode: z.enum(['template', 'text'], { errorMap: () => ({ message: 'Choose a template or plain text.' }) }),
  templateName: z.string().trim().regex(/^[A-Za-z0-9_]{1,512}$/, 'Choose the template to send.').optional(),
  language: z.string().trim().regex(/^[A-Za-z]{2,3}([_-][A-Za-z0-9]{2,8})?$/, 'Enter the template language, like en.').default('en'),
  variables: z.string().max(4000, 'Use fewer variables.').optional(),
  message: z.string().max(4000, 'Use 4,000 characters or fewer.').refine((v) => !v.includes('\u0000'), CONTROL_CHARS_MESSAGE).optional(),
  leadId: z.string().uuid().optional(),
  confirmed: z.literal(true, { errorMap: () => ({ message: 'Confirm that this person agreed to receive the test.' }) }),
}).superRefine((v, ctx) => {
  if (v.countryCode.length + v.number.length > 15) ctx.addIssue({ code: 'custom', path: ['number'], message: 'That number is too long. Enter it without the country code.' });
  if (v.mode === 'template' && !v.templateName) ctx.addIssue({ code: 'custom', path: ['templateName'], message: 'Choose the template to send.' });
  if (v.mode === 'text' && !v.message?.trim()) ctx.addIssue({ code: 'custom', path: ['message'], message: 'Write the message.' });
  const { problems } = parseTemplateVariables(v.variables);
  if (problems.length) ctx.addIssue({ code: 'custom', path: ['variables'], message: problems[0]! });
});
export type WhatsAppTestInput = z.infer<typeof whatsappTestSchema>;

/** `code` is MyOperator's short error code (for example CHAT_4001), which is safe to show; `message` is wording written by this app. */
export interface WhatsAppTestResult { ok: boolean; messageId?: string; message?: string; code?: string }

/** An approved WhatsApp template from the MyOperator account, for choosing in a campaign step. */
export interface WhatsAppTemplateDto { name: string; language: string; category: string | null; bodyText: string | null }
