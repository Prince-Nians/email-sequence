import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';
import { devOutboxEnabled } from '../modules/mail/mail.module';

const base = { DATABASE_URL: 'postgresql://x', ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'), SESSION_SECRET: 'x'.repeat(32) };

describe('configuration fails closed', () => {
  it('requires NODE_ENV instead of defaulting to development', () => {
    expect(() => loadConfig({ ...base } as NodeJS.ProcessEnv)).toThrow(/Invalid environment configuration/);
  });
  it('refuses production without a proxy secret, with the dev outbox, or with the dev mail transport', () => {
    const prod = { ...base, NODE_ENV: 'production' };
    expect(() => loadConfig({ ...prod, MAIL_TRANSPORT: 'dev' } as NodeJS.ProcessEnv)).toThrow(/PROXY_SECRET|MAIL_TRANSPORT/);
    expect(() => loadConfig({ ...prod, PROXY_SECRET: 'p'.repeat(20), ENABLE_DEV_OUTBOX: '1' } as NodeJS.ProcessEnv)).toThrow(/ENABLE_DEV_OUTBOX/);
  });
  it('accepts SMTP in production, requires its settings, and rejects a half-configured transport', () => {
    const prod = { ...base, NODE_ENV: 'production', PROXY_SECRET: 'p'.repeat(20) };
    expect(() => loadConfig({ ...prod, MAIL_TRANSPORT: 'smtp' } as NodeJS.ProcessEnv)).toThrow(/SMTP_HOST and MAIL_FROM/);
    const ok = loadConfig({ ...prod, MAIL_TRANSPORT: 'smtp', SMTP_HOST: 'smtp.example.com', MAIL_FROM: 'NiansMail <hello@example.com>' } as NodeJS.ProcessEnv);
    expect(ok).toMatchObject({ MAIL_TRANSPORT: 'smtp', SMTP_PORT: 587 });
  });
  it('uses PORT from the host unless API_PORT is set', () => {
    expect(loadConfig({ ...base, NODE_ENV: 'development', PORT: '10000' } as NodeJS.ProcessEnv).API_PORT).toBe(10000);
    expect(loadConfig({ ...base, NODE_ENV: 'development', PORT: '10000', API_PORT: '4100' } as NodeJS.ProcessEnv).API_PORT).toBe(4100);
    expect(loadConfig({ ...base, NODE_ENV: 'development' } as NodeJS.ProcessEnv).API_PORT).toBe(4000);
  });
  it('binds to loopback by default', () => {
    expect(loadConfig({ ...base, NODE_ENV: 'development' } as NodeJS.ProcessEnv).API_HOST).toBe('127.0.0.1');
  });
});

describe('dev outbox exposure (finding: failed open when NODE_ENV was unset)', () => {
  it('needs an explicit flag AND a development or test environment', () => {
    expect(devOutboxEnabled({ NODE_ENV: 'development' } as NodeJS.ProcessEnv)).toBe(false);
    expect(devOutboxEnabled({} as NodeJS.ProcessEnv)).toBe(false);
    expect(devOutboxEnabled({ ENABLE_DEV_OUTBOX: '1' } as NodeJS.ProcessEnv)).toBe(false);
    expect(devOutboxEnabled({ ENABLE_DEV_OUTBOX: '1', NODE_ENV: 'production' } as NodeJS.ProcessEnv)).toBe(false);
    expect(devOutboxEnabled({ ENABLE_DEV_OUTBOX: '1', NODE_ENV: 'staging' } as NodeJS.ProcessEnv)).toBe(false);
    expect(devOutboxEnabled({ ENABLE_DEV_OUTBOX: '1', NODE_ENV: 'development' } as NodeJS.ProcessEnv)).toBe(true);
  });
});
