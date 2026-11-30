import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFakeImap, startSmtp, type TestServer } from '../../test/mail-servers';
import { describeConnectionError, sanitizeDetail, SmtpImapProvider, type VerifyTarget } from './mail-provider';

const requireFromHere = createRequire(`${process.cwd()}/package.json`);
const USER = 'sam@example.test';
const PASS = 'correct-horse-battery-staple';
const provider = new SmtpImapProvider();
const relaxed = { strictTls: false, timeoutMs: 4000 };
const target = (port: number, over: Partial<VerifyTarget> = {}): VerifyTarget => ({ host: 'localhost', ip: '127.0.0.1', port, security: 'starttls', username: USER, password: PASS, ...over });

let smtpStart: Awaited<ReturnType<typeof startSmtp>>;
let smtpSsl: Awaited<ReturnType<typeof startSmtp>>;
let imap: Awaited<ReturnType<typeof startFakeImap>>;
const toClose: TestServer[] = [];

beforeAll(async () => {
  smtpStart = await startSmtp({ username: USER, password: PASS });
  smtpSsl = await startSmtp({ username: USER, password: PASS, secure: true });
  imap = await startFakeImap({ username: USER, password: PASS });
  toClose.push(smtpStart, smtpSsl, imap);
});
afterAll(async () => { await Promise.all(toClose.map((s) => s.close())); });

describe('SMTP check', () => {
  it('passes with the right login over STARTTLS and over SSL', async () => {
    expect(await provider.verifySmtp(target(smtpStart.port), relaxed)).toEqual({ ok: true });
    expect(await provider.verifySmtp(target(smtpSsl.port, { security: 'ssl' }), relaxed)).toEqual({ ok: true });
  });

  it('says the login was refused for a wrong password, and never repeats the password', async () => {
    const bad = 'not-the-password-123';
    const r = await provider.verifySmtp(target(smtpStart.port, { password: bad }), relaxed);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/username and password/i);
    expect(r.message).toMatch(/app password/i);
    expect(JSON.stringify(r)).not.toContain(bad);
  });

  it('refuses a certificate it cannot trust when TLS is strict (the production setting)', async () => {
    const loginsBefore = smtpStart.logins.length;
    const r = await provider.verifySmtp(target(smtpStart.port), { strictTls: true, timeoutMs: 4000 });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/certificate/i);
    expect(smtpStart.logins.length).toBe(loginsBefore); // the password was never sent over the untrusted connection
  });

  it('reports a closed port, and an SSL setting on a STARTTLS port, in words', async () => {
    const closed = await startSmtp({ username: USER, password: PASS });
    const port = closed.port;
    await closed.close();
    expect((await provider.verifySmtp(target(port), relaxed)).message).toMatch(/refused the connection/i);
    const wrongMode = await provider.verifySmtp(target(smtpStart.port, { security: 'ssl' }), relaxed);
    expect(wrongMode.ok).toBe(false);
    expect(wrongMode.message).toBeTruthy();
  });
});

describe('IMAP check', () => {
  it('passes with the right login', async () => {
    expect(await provider.verifyImap(target(imap.port, { security: 'ssl' }), relaxed)).toEqual({ ok: true });
  });

  it('says the login was refused for a wrong password, and never repeats the password', async () => {
    const bad = 'wrong-imap-password-9';
    const r = await provider.verifyImap(target(imap.port, { security: 'ssl', password: bad }), relaxed);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/username and password/i);
    expect(JSON.stringify(r)).not.toContain(bad);
  });

  it('refuses an untrusted certificate when TLS is strict', async () => {
    const r = await provider.verifyImap(target(imap.port, { security: 'ssl' }), { strictTls: true, timeoutMs: 4000 });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/certificate/i);
  });

  it('does not log in over a connection that failed the certificate check', async () => {
    const before = imap.commands.filter((c) => c === 'LOGIN' || c === 'AUTHENTICATE').length;
    await provider.verifyImap(target(imap.port, { security: 'ssl' }), { strictTls: true, timeoutMs: 4000 });
    expect(imap.commands.filter((c) => c === 'LOGIN' || c === 'AUTHENTICATE').length).toBe(before);
  });

  it('gives up when a server does not answer in time', async () => {
    const net = await import('node:net');
    const silent = net.createServer(() => undefined); // accepts the connection and says nothing
    await new Promise<void>((r) => silent.listen(0, '127.0.0.1', r));
    const port = (silent.address() as import('node:net').AddressInfo).port;
    const started = Date.now();
    const r = await provider.verifyImap(target(port, { security: 'ssl' }), { strictTls: false, timeoutMs: 600 });
    silent.close();
    expect(r.ok).toBe(false);
    expect(Date.now() - started).toBeLessThan(4000);
  });
});

describe('error wording', () => {
  const t = { host: 'smtp.example.test', port: 587, password: 'hunter2hunter2' };

  it('maps common failures to advice a person can act on', () => {
    expect(describeConnectionError({ code: 'EAUTH' }, 'smtp', t).message).toMatch(/app password/i);
    expect(describeConnectionError({ authenticationFailed: true }, 'imap', t).message).toMatch(/username and password/i);
    expect(describeConnectionError({ code: 'ECONNREFUSED' }, 'smtp', t).message).toContain('smtp.example.test:587');
    expect(describeConnectionError({ code: 'ETIMEDOUT' }, 'smtp', t).message).toMatch(/did not answer/i);
    expect(describeConnectionError({ code: 'DEPTH_ZERO_SELF_SIGNED_CERT' }, 'smtp', t).message).toMatch(/certificate/i);
    expect(describeConnectionError({ code: 'ERR_SSL_WRONG_VERSION_NUMBER' }, 'imap', t).message).toMatch(/993/);
    expect(describeConnectionError({ code: 'ENOTFOUND' }, 'smtp', t).message).toMatch(/find a mail server/i);
    expect(describeConnectionError(new Error('something odd'), 'smtp', t).message).toMatch(/could not complete the SMTP check/i);
  });

  it('removes the password and addresses from server text before showing it', () => {
    expect(sanitizeDetail(`535 login failed for pat@example.test with hunter2hunter2`, 'hunter2hunter2')).toBe('535 login failed for [address] with [hidden]');
    expect(sanitizeDetail('x'.repeat(400), 'abc')!.length).toBe(160);
    expect(sanitizeDetail('', 'abc')).toBeUndefined();
    expect(sanitizeDetail(undefined, 'abc')).toBeUndefined();
    const e = describeConnectionError({ code: 'EAUTH', response: '535 bad password hunter2hunter2' }, 'smtp', t);
    expect(e.detail).not.toContain('hunter2hunter2');
  });
});

describe('hostile servers (a user can point a check at any server on the internet)', () => {
  const net = require('node:net') as typeof import('node:net');
  const open: import('node:net').Server[] = [];
  const serve = async (onConnection: (socket: import('node:net').Socket) => void) => {
    const server = net.createServer(onConnection);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    open.push(server);
    return (server.address() as import('node:net').AddressInfo).port;
  };
  afterAll(() => { for (const s of open) s.close(); });

  it('masks addresses in a huge server reply in linear time (a naive pattern froze the server for minutes)', () => {
    const started = Date.now();
    const out = sanitizeDetail('a'.repeat(2_000_000), 'secret-password');
    expect(Date.now() - started).toBeLessThan(200);
    expect(out!.length).toBe(160);
    expect(sanitizeDetail('x'.repeat(100_000) + '@' + 'y'.repeat(100_000), 'abc')!.length).toBeLessThanOrEqual(160);
  });

  it('masks addresses the same way as before on ordinary replies', () => {
    expect(sanitizeDetail('550 5.1.1 <pat@example.test>: user unknown, try lee@example.test', 'abcdef')).toBe('550 5.1.1 <[address]>: user unknown, try [address]');
    expect(sanitizeDetail('@ alone and a@ and @b stay', 'abcdef')).toBe('@ alone and a@ and @b stay');
  });

  it('does not stall on an SMTP server that answers with a megabyte and no line end', async () => {
    const port = await serve((socket) => { socket.on('error', () => undefined); socket.write('220 ' + 'a'.repeat(1_000_000)); });
    const started = Date.now();
    const r = await provider.verifySmtp(target(port, { security: 'starttls' }), relaxed);
    expect(r.ok).toBe(false);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('cuts off an SMTP server that keeps talking one byte at a time, at the overall deadline', async () => {
    let destroyed = false;
    const port = await serve((socket) => {
      socket.on('error', () => undefined);
      socket.on('close', () => { destroyed = true; });
      const timer = setInterval(() => socket.write('2'), 100); // never finishes a line, never goes quiet
      socket.on('close', () => clearInterval(timer));
    });
    const started = Date.now();
    const r = await provider.verifySmtp(target(port, { security: 'starttls' }), { strictTls: false, timeoutMs: 500 });
    expect(r.ok).toBe(false);
    expect(Date.now() - started).toBeLessThan(2500);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(destroyed).toBe(true); // the connection was closed, not left running
  });

  it('refuses an IMAP server that sends an endless line, without buffering it', async () => {
    const tls = await import('node:tls');
    const opts = (requireFromHere('smtp-server/lib/tls-options') as (o: object) => { key: string; cert: string })({});
    const server = tls.createServer({ key: opts.key, cert: opts.cert }, (socket) => {
      socket.on('error', () => undefined);
      socket.write('* OK ready\r\n');
      const chunk = 'x'.repeat(64 * 1024);
      const timer = setInterval(() => socket.write(chunk), 5); // 12 MB/s with no line break
      socket.on('close', () => clearInterval(timer));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    open.push(server as unknown as import('node:net').Server);
    const port = (server.address() as import('node:net').AddressInfo).port;
    const started = Date.now();
    const r = await provider.verifyImap(target(port, { security: 'ssl' }), { strictTls: false, timeoutMs: 3000 });
    expect(r.ok).toBe(false);
    expect(Date.now() - started).toBeLessThan(5000);
  });
});
