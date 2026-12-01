import { z } from 'zod';

const schema = z.object({
  /** Required: a missing value must not silently mean "development". */
  NODE_ENV: z.enum(['development', 'test', 'production']),
  API_PORT: z.coerce.number().int().default(4000),
  /** Comma-separated list of origins allowed to call the API with cookies. */
  WEB_ORIGIN: z.string().min(1).default('http://localhost:3000'),
  /** Shared with the web app's /api proxy. Only requests that present it may state the client IP. */
  PROXY_SECRET: z.string().min(16).optional(),
  /** Interface to listen on. Keep it private; only the web app's proxy should reach the API. */
  API_HOST: z.string().default('127.0.0.1'),
  /** Must be set to "1" to expose GET /dev/outbox, and only outside production. */
  ENABLE_DEV_OUTBOX: z.enum(['0', '1']).default('0'),
  /**
   * Development and tests only. Lets mailbox connections target private addresses (localhost), any port, plain-text
   * connections and self-signed certificates, so a local test mail server can be used. Refused in production, where
   * each of those would let a user aim the server at internal services.
   */
  MAIL_DEV_RELAXED: z.enum(['0', '1']).default('0'),
  /** `dev` logs emails instead of sending them (development only). `smtp` sends through any SMTP provider (Resend, Postmark, SES, Gmail...). */
  MAIL_TRANSPORT: z.enum(['dev', 'smtp']).default('dev'),
  SMTP_HOST: z.string().min(1).optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_USER: z.string().min(1).optional(),
  SMTP_PASS: z.string().min(1).optional(),
  /** The From address, e.g. "NiansMail <hello@yourdomain.com>". Must be a sender your provider has verified. */
  MAIL_FROM: z.string().min(3).optional(),
  /**
   * Google and Microsoft sign-in for mailboxes ("Continue with Google"). Created by whoever owns this deployment, in the
   * Google Cloud console and the Microsoft Entra admin center (see INTEGRATIONS.md). A provider is offered only when both its
   * id and its secret are set. The secret stays on the server: it is never sent to the browser, logged or stored.
   */
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  MICROSOFT_CLIENT_ID: z.string().min(1).optional(),
  MICROSOFT_CLIENT_SECRET: z.string().min(1).optional(),
  /** `common` accepts personal and work accounts. Use `organizations` for work accounts only, or one tenant's id. */
  MICROSOFT_TENANT: z.string().regex(/^[A-Za-z0-9.-]{1,100}$/, 'letters, digits, dots and dashes only').default('common'),
  /**
   * Development and tests only: send sign-in to a fake Google and Microsoft on this machine (see dev:mailservers) instead of
   * the real ones. Needs MAIL_DEV_RELAXED=1 and is refused in production.
   */
  OAUTH_DEV_BASE: z.string().url().optional(),
  /** Development and tests only: send Twilio checks to a fake Twilio on this machine (see dev:mailservers) instead of api.twilio.com. Needs MAIL_DEV_RELAXED=1; refused in production. */
  CHANNELS_DEV_BASE: z.string().url().optional(),
  DATABASE_URL: z.string().min(1),
  ENCRYPTION_KEY: z.string().min(1),
  SESSION_SECRET: z.string().min(16),
  SENTRY_DSN: z.string().optional(),
});
export type AppConfig = z.infer<typeof schema>;
export const webOrigins = (c: AppConfig): string[] => c.WEB_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean);
export const primaryWebOrigin = (c: AppConfig): string => webOrigins(c)[0] ?? 'http://localhost:3000';

let cached: AppConfig | undefined;
/** Validated once; fails fast at boot with a readable message. Never logs values. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  if (cached && env === process.env) return cached;
  // Hosts such as Render, Railway and Fly set PORT; honour it unless API_PORT is given explicitly.
  const parsed = schema.safeParse({ ...env, API_PORT: env.API_PORT ?? env.PORT });
  if (!parsed.success) {
    const keys = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid environment configuration. Problem keys: ${keys}`);
  }
  if (parsed.data.NODE_ENV === 'production' && parsed.data.ENABLE_DEV_OUTBOX === '1')
    throw new Error('ENABLE_DEV_OUTBOX=1 cannot be used in production.');
  if (parsed.data.NODE_ENV === 'production' && parsed.data.MAIL_DEV_RELAXED === '1')
    throw new Error('MAIL_DEV_RELAXED=1 cannot be used in production.');
  const d = parsed.data;
  if (!d.GOOGLE_CLIENT_ID !== !d.GOOGLE_CLIENT_SECRET) throw new Error('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together.');
  if (!d.MICROSOFT_CLIENT_ID !== !d.MICROSOFT_CLIENT_SECRET) throw new Error('MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET must be set together.');
  if (d.OAUTH_DEV_BASE && d.NODE_ENV === 'production') throw new Error('OAUTH_DEV_BASE cannot be used in production.');
  if (d.OAUTH_DEV_BASE && d.MAIL_DEV_RELAXED !== '1') throw new Error('OAUTH_DEV_BASE needs MAIL_DEV_RELAXED=1.');
  if (d.CHANNELS_DEV_BASE && d.NODE_ENV === 'production') throw new Error('CHANNELS_DEV_BASE cannot be used in production.');
  if (d.CHANNELS_DEV_BASE && d.MAIL_DEV_RELAXED !== '1') throw new Error('CHANNELS_DEV_BASE needs MAIL_DEV_RELAXED=1.');
  if (parsed.data.NODE_ENV === 'production' && !parsed.data.PROXY_SECRET)
    throw new Error('PROXY_SECRET is required in production so client IPs for rate limiting can be trusted.');
  if (parsed.data.MAIL_TRANSPORT === 'smtp' && (!parsed.data.SMTP_HOST || !parsed.data.MAIL_FROM))
    throw new Error('MAIL_TRANSPORT=smtp needs SMTP_HOST and MAIL_FROM (and usually SMTP_USER and SMTP_PASS).');
  if (parsed.data.NODE_ENV === 'production' && parsed.data.MAIL_TRANSPORT === 'dev')
    throw new Error('MAIL_TRANSPORT=dev cannot be used in production. Set MAIL_TRANSPORT=smtp and the SMTP_* variables.');
  if (Buffer.from(parsed.data.ENCRYPTION_KEY, 'base64').length !== 32)
    throw new Error('ENCRYPTION_KEY must be 32 bytes, base64 encoded');
  if (env === process.env) cached = parsed.data;
  return parsed.data;
}

/** Development convenience: read the repo-root .env if present. Real deployments set variables directly. */
export function loadDotEnvForDev(): void {
  if (process.env.NODE_ENV === 'production') return;
  for (const path of ['.env', '../.env', '../../.env']) {
    try { process.loadEnvFile(path); return; } catch { /* try the next location */ }
  }
}
