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
  MAIL_TRANSPORT: z.enum(['dev']).default('dev'),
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
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const keys = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid environment configuration. Problem keys: ${keys}`);
  }
  if (parsed.data.NODE_ENV === 'production' && parsed.data.ENABLE_DEV_OUTBOX === '1')
    throw new Error('ENABLE_DEV_OUTBOX=1 cannot be used in production.');
  if (parsed.data.NODE_ENV === 'production' && !parsed.data.PROXY_SECRET)
    throw new Error('PROXY_SECRET is required in production so client IPs for rate limiting can be trusted.');
  if (parsed.data.NODE_ENV === 'production' && parsed.data.MAIL_TRANSPORT === 'dev')
    throw new Error('MAIL_TRANSPORT=dev cannot be used in production: no real mail transport is configured yet.');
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
