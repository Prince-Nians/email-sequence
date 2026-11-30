import { describe, expect, it } from 'vitest';
import { connectMailboxSchema, mailboxConnectionSchema, mailboxStatus, PROVIDER_PRESETS, presetForEmail, updateMailboxSchema } from './mailboxes';

const good = {
  email: ' Sam@Example.com ', password: 'abcd efgh ijkl mnop',
  smtp: { host: ' SMTP.Example.com ', port: '465', security: 'ssl' },
  imap: { host: 'imap.example.com', port: 993, security: 'ssl' },
};

describe('mailbox connection input', () => {
  it('normalises the address and server names, accepts ports typed as text, and keeps the password exactly as typed', () => {
    const r = mailboxConnectionSchema.parse(good);
    expect(r.email).toBe('sam@example.com');
    expect(r.smtp).toMatchObject({ host: 'smtp.example.com', port: 465, security: 'ssl' });
    expect(r.password).toBe('abcd efgh ijkl mnop'); // spaces in app passwords are kept
    expect(mailboxConnectionSchema.parse({ ...good, password: ' padded ' }).password).toBe(' padded ');
  });

  it('refuses things that are not a server name: schemes, paths, spaces, ports', () => {
    const bad = (host: string, port: unknown = 587) => mailboxConnectionSchema.safeParse({ ...good, smtp: { host, port, security: 'ssl' } }).success;
    expect(bad('smtp.gmail.com')).toBe(true);
    expect(bad('https://smtp.gmail.com')).toBe(false);
    expect(bad('smtp.gmail.com/path')).toBe(false);
    expect(bad('smtp gmail.com')).toBe(false);
    expect(bad('')).toBe(false);
    expect(bad('smtp.gmail.com', 0)).toBe(false);
    expect(bad('smtp.gmail.com', 70000)).toBe(false);
    expect(bad('smtp.gmail.com', 'abc')).toBe(false);
  });

  it('does not offer an unencrypted connection', () => {
    expect(mailboxConnectionSchema.safeParse({ ...good, smtp: { ...good.smtp, security: 'none' } }).success).toBe(false);
    expect(mailboxConnectionSchema.safeParse({ ...good, smtp: { ...good.smtp, security: 'starttls' } }).success).toBe(true);
  });

  it('refuses control characters (line breaks) in the username and password', () => {
    expect(mailboxConnectionSchema.safeParse({ ...good, password: 'a\nb' }).success).toBe(false);
    expect(mailboxConnectionSchema.safeParse({ ...good, smtp: { ...good.smtp, username: 'a\r\nb' } }).success).toBe(false);
  });

  it('defaults the daily limit to 30 and caps it at 500', () => {
    expect(connectMailboxSchema.parse(good).dailyLimit).toBe(30);
    expect(connectMailboxSchema.safeParse({ ...good, dailyLimit: 501 }).success).toBe(false);
    expect(connectMailboxSchema.safeParse({ ...good, dailyLimit: 0 }).success).toBe(false);
    expect(connectMailboxSchema.safeParse({ ...good, dailyLimit: '45' }).success).toBe(true);
  });

  it('needs something to change when updating', () => {
    expect(updateMailboxSchema.safeParse({}).success).toBe(false);
    expect(updateMailboxSchema.safeParse({ fromName: null }).success).toBe(true);
    expect(updateMailboxSchema.safeParse({ dailyLimit: 20 }).success).toBe(true);
  });
});

describe('status and presets', () => {
  it('paused wins over everything, otherwise the last check decides', () => {
    expect(mailboxStatus({ pausedAt: new Date(), lastCheckOk: true })).toBe('paused');
    expect(mailboxStatus({ pausedAt: new Date(), lastCheckOk: false })).toBe('paused');
    expect(mailboxStatus({ pausedAt: null, lastCheckOk: true })).toBe('connected');
    expect(mailboxStatus({ pausedAt: null, lastCheckOk: false })).toBe('error');
  });

  it('suggests a provider from the address and falls back to custom', () => {
    expect(presetForEmail('Someone@Gmail.com').id).toBe('gmail');
    expect(presetForEmail('a@outlook.com').id).toBe('outlook');
    expect(presetForEmail('a@yahoo.com').id).toBe('yahoo');
    expect(presetForEmail('a@mycompany.io').id).toBe('custom');
    expect(presetForEmail('no-at-sign').id).toBe('custom');
  });

  it('only ships presets that pass the same validation as typed settings', () => {
    for (const p of PROVIDER_PRESETS.filter((x) => x.id !== 'custom')) {
      const r = mailboxConnectionSchema.safeParse({ email: 'a@b.co', password: 'x', smtp: p.smtp, imap: p.imap });
      expect(r.success, p.id).toBe(true);
      expect(p.passwordHelp.length).toBeGreaterThan(20);
    }
  });
});
