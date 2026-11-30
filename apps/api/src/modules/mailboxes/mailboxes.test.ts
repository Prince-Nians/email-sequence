import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CryptoService } from '../../common/crypto.service';
import { createTestApp, memberOf, workspaceFor, type TestApp } from '../../test/harness';
import { startFakeImap, startSmtp, type TestServer } from '../../test/mail-servers';
import { MailboxesService, OutboundGate } from './mailboxes.service';

const USER = 'sam@example.test';
const PASS = 'a-very-secret-app-password-7391';

let t: TestApp;
let smtp: Awaited<ReturnType<typeof startSmtp>>;
let imap: Awaited<ReturnType<typeof startFakeImap>>;
let service: MailboxesService;
const servers: TestServer[] = [];

beforeAll(async () => {
  t = await createTestApp();
  service = t.app.get(MailboxesService);
  service.settings.timeoutMs = 3000;
  smtp = await startSmtp({ username: USER, password: PASS });
  imap = await startFakeImap({ username: USER, password: PASS });
  servers.push(smtp, imap);
});
afterAll(async () => { await Promise.all(servers.map((s) => s.close())); await t.app.close(); });
beforeEach(async () => { await t.reset(); smtp.setPassword(PASS); imap.setPassword(PASS); });
afterEach(() => { service.settings.relaxed = true; service.settings.resolver = undefined; });

type W = Awaited<ReturnType<typeof workspaceFor>>;
const base = (w: W) => `/api/v1/workspaces/${w.ws}/mailboxes`;
const conn = (over: Record<string, unknown> = {}) => ({
  email: USER, password: PASS,
  smtp: { host: '127.0.0.1', port: smtp.port, security: 'starttls' },
  imap: { host: '127.0.0.1', port: imap.port, security: 'ssl' },
  ...over,
});
const connect = async (w: W, over: Record<string, unknown> = {}) => (await w.post(base(w), conn(over)).expect(201)).body.data;
const everything = (x: unknown) => JSON.stringify(x);

describe('connecting a mailbox', () => {
  it('connects, shows it as connected, and never returns the password', async () => {
    const w = await workspaceFor(t);
    const res = await w.post(base(w), { ...conn(), fromName: 'Sam at Acme', dailyLimit: 40 }).expect(201);
    expect(res.body.data).toMatchObject({
      email: USER, fromName: 'Sam at Acme', provider: 'smtp_imap', status: 'connected', statusMessage: null, dailyLimit: 40,
      smtp: { host: '127.0.0.1', port: smtp.port, security: 'starttls', username: USER },
      imap: { host: '127.0.0.1', port: imap.port, security: 'ssl', username: USER },
    });
    expect(res.body.data.lastCheckedAt).toBeTruthy();
    expect(everything(res.body)).not.toContain(PASS);

    const list = await w.get(base(w)).expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(everything(list.body)).not.toContain(PASS);
    const one = await w.get(`${base(w)}/${res.body.data.id}`).expect(200);
    expect(one.body.data.id).toBe(res.body.data.id);
    expect(everything(one.body)).not.toContain(PASS);
  });

  it('stores the password encrypted, bound to this mailbox, and nowhere else in the database', async () => {
    const w = await workspaceFor(t);
    const mb = await connect(w);
    const cred = await t.prisma.mailboxCredential.findUniqueOrThrow({ where: { mailboxId: mb.id } });
    expect(cred.keyVersion).toBe(1);
    expect(cred.ciphertext).not.toContain(PASS);
    expect(Buffer.from(cred.ciphertext, 'base64').toString('utf8')).not.toContain(PASS);

    const crypto = t.app.get(CryptoService);
    expect(JSON.parse(crypto.open(cred, `mailbox:${w.ws}:${mb.id}`))).toEqual({ password: PASS });
    expect(() => crypto.open(cred, `mailbox:${w.ws}:someone-else`)).toThrow();

    // The password must not appear in any other column or in the audit trail.
    const rows = await t.prisma.$queryRawUnsafe<{ t: string }[]>(`SELECT row_to_json(m)::text AS t FROM mailboxes m UNION ALL SELECT row_to_json(a)::text FROM audit_logs a`);
    expect(rows.map((r) => r.t).join('\n')).not.toContain(PASS);
    const audit = await t.prisma.auditLog.findFirst({ where: { action: 'mailbox.connected', targetId: mb.id } });
    expect(audit).toBeTruthy();
  });

  it('saves nothing when the login is wrong, and says which side failed', async () => {
    const w = await workspaceFor(t);
    const res = await w.post(base(w), conn({ password: 'definitely-wrong-password' })).expect(400);
    expect(res.body.error.message).toMatch(/Nothing was saved/);
    expect(res.body.error.details.smtp).toMatchObject({ ok: false });
    expect(res.body.error.details.smtp.message).toMatch(/username and password/i);
    expect(res.body.error.details.imap.ok).toBe(false);
    expect(everything(res.body)).not.toContain('definitely-wrong-password');
    expect(await t.prisma.mailbox.count()).toBe(0);
    expect(await t.prisma.mailboxCredential.count()).toBe(0);
  });

  it('refuses when sending works but reading replies does not, because stop-on-reply depends on reading', async () => {
    const w = await workspaceFor(t);
    imap.setPassword('imap-only-has-another-password');
    const res = await w.post(base(w), conn()).expect(400);
    expect(res.body.error.details.smtp.ok).toBe(true);
    expect(res.body.error.details.imap.ok).toBe(false);
    expect(await t.prisma.mailbox.count()).toBe(0);
  });

  it('can test a connection without saving anything', async () => {
    const w = await workspaceFor(t);
    const ok = await w.post(`${base(w)}/test`, conn()).expect(200);
    expect(ok.body.data).toMatchObject({ ok: true, smtp: { ok: true }, imap: { ok: true } });
    const bad = await w.post(`${base(w)}/test`, conn({ password: 'nope-nope-nope' })).expect(200);
    expect(bad.body.data.ok).toBe(false);
    expect(await t.prisma.mailbox.count()).toBe(0);
  });

  it('lower-cases the address and refuses the same mailbox twice', async () => {
    const w = await workspaceFor(t);
    const mb = await connect(w, { email: USER.toUpperCase().replace('@EXAMPLE.TEST', '@Example.Test'), smtp: conn().smtp, imap: conn().imap });
    expect(mb.email).toBe(USER);
    await w.post(base(w), conn()).expect(409);
    expect(await t.prisma.mailbox.count()).toBe(1);
  });

  it('allows the same address in a different workspace', async () => {
    const a = await workspaceFor(t, 'Alpha');
    const b = await workspaceFor(t, 'Beta');
    await connect(a);
    await connect(b);
    expect(await t.prisma.mailbox.count()).toBe(2);
  });

  it('rejects malformed settings with a message for each problem', async () => {
    const w = await workspaceFor(t);
    const bad = async (over: Record<string, unknown>) => (await w.post(base(w), conn(over)).expect(400)).body.error;
    expect((await bad({ smtp: { host: 'https://smtp.gmail.com', port: 465, security: 'ssl' } })).details[0].path).toBe('smtp.host');
    expect((await bad({ smtp: { host: 'smtp.gmail.com', port: 0, security: 'ssl' } })).details[0].path).toBe('smtp.port');
    expect((await bad({ imap: { host: 'imap.gmail.com', port: 993, security: 'none' } })).details[0].message).toMatch(/SSL\/TLS or STARTTLS/);
    expect((await bad({ password: '' })).details[0].path).toBe('password');
    expect((await bad({ email: 'not-an-email' })).details[0].path).toBe('email');
    expect((await bad({ dailyLimit: 0 })).details[0].path).toBe('dailyLimit');
    expect((await bad({ dailyLimit: 501 })).details[0].path).toBe('dailyLimit');
    expect((await bad({ fromName: 'Sam\r\nBcc: x@y.z' })).details[0].path).toBe('fromName');
    expect(await t.prisma.mailbox.count()).toBe(0);
  });
});

describe('managing a mailbox', () => {
  it('changes the display name and daily limit, with limits enforced', async () => {
    const w = await workspaceFor(t);
    const mb = await connect(w);
    const res = await w.patch(`${base(w)}/${mb.id}`, { fromName: 'Sam', dailyLimit: 55 }).expect(200);
    expect(res.body.data).toMatchObject({ fromName: 'Sam', dailyLimit: 55 });
    await w.patch(`${base(w)}/${mb.id}`, { dailyLimit: 0 }).expect(400);
    await w.patch(`${base(w)}/${mb.id}`, { dailyLimit: 9999 }).expect(400);
    await w.patch(`${base(w)}/${mb.id}`, {}).expect(400);
    expect((await w.patch(`${base(w)}/${mb.id}`, { fromName: null }).expect(200)).body.data.fromName).toBeNull();
  });

  it('pauses and resumes, and records both', async () => {
    const w = await workspaceFor(t);
    const mb = await connect(w);
    const paused = (await w.post(`${base(w)}/${mb.id}/pause`).expect(200)).body.data;
    expect(paused.status).toBe('paused');
    expect(paused.pausedAt).toBeTruthy();
    const resumed = (await w.post(`${base(w)}/${mb.id}/resume`).expect(200)).body.data;
    expect(resumed.status).toBe('connected');
    expect(await t.prisma.auditLog.count({ where: { action: { in: ['mailbox.paused', 'mailbox.resumed'] } } })).toBe(2);
  });

  it('notices when the provider stops accepting the stored password, then recovers when a new one is saved', async () => {
    const w = await workspaceFor(t);
    const mb = await connect(w);

    smtp.setPassword('changed-at-provider-1'); imap.setPassword('changed-at-provider-1');
    const failed = (await w.post(`${base(w)}/${mb.id}/test`).expect(200)).body.data;
    expect(failed.result.ok).toBe(false);
    expect(failed.mailbox.status).toBe('error');
    expect(failed.mailbox.statusMessage).toMatch(/Sending:.*username and password/);
    expect(failed.mailbox.statusMessage).toMatch(/Replies:.*username and password/);
    expect((await w.get(`${base(w)}/${mb.id}`).expect(200)).body.data.status).toBe('error');

    await w.put(`${base(w)}/${mb.id}/credentials`, { password: 'still-the-old-one' }).expect(400); // a wrong new password changes nothing
    expect((await w.get(`${base(w)}/${mb.id}`).expect(200)).body.data.status).toBe('error');

    const fixed = (await w.put(`${base(w)}/${mb.id}/credentials`, { password: 'changed-at-provider-1' }).expect(200)).body.data;
    expect(fixed.status).toBe('connected');
    expect(everything(fixed)).not.toContain('changed-at-provider-1');
    const cred = await t.prisma.mailboxCredential.findUniqueOrThrow({ where: { mailboxId: mb.id } });
    expect(JSON.parse(t.app.get(CryptoService).open(cred, `mailbox:${w.ws}:${mb.id}`))).toEqual({ password: 'changed-at-provider-1' });
    expect((await w.post(`${base(w)}/${mb.id}/test`).expect(200)).body.data.result.ok).toBe(true);
  });

  it('keeps a paused mailbox paused when it is re-checked', async () => {
    const w = await workspaceFor(t);
    const mb = await connect(w);
    await w.post(`${base(w)}/${mb.id}/pause`).expect(200);
    const r = (await w.post(`${base(w)}/${mb.id}/test`).expect(200)).body.data;
    expect(r.result.ok).toBe(true);
    expect(r.mailbox.status).toBe('paused');
  });

  it('removes a mailbox: the password is erased at once, and connecting the same address again restores it', async () => {
    const w = await workspaceFor(t);
    const mb = await connect(w);
    await w.del(`${base(w)}/${mb.id}`).expect(200);
    expect(await t.prisma.mailboxCredential.count()).toBe(0);
    expect((await w.get(base(w)).expect(200)).body.data).toEqual([]);
    await w.get(`${base(w)}/${mb.id}`).expect(404);
    await w.post(`${base(w)}/${mb.id}/pause`).expect(404);
    await w.del(`${base(w)}/${mb.id}`).expect(404);
    expect(await t.prisma.mailbox.count()).toBe(1); // the row stays for future history

    const again = await connect(w);
    expect(again.id).toBe(mb.id);
    expect(again.status).toBe('connected');
    expect(await t.prisma.mailboxCredential.count()).toBe(1);
  });
});

describe('who can do what', () => {
  it('lets every member read, and members and above connect and manage; viewers cannot', async () => {
    const owner = await workspaceFor(t);
    const mb = await connect(owner);
    const viewer = await memberOf(t, owner, 'viewer');
    const member = await memberOf(t, owner, 'member');

    await viewer.get(base(owner)).expect(200);
    await viewer.get(`${base(owner)}/${mb.id}`).expect(200);
    await viewer.post(base(owner), conn({ email: 'other@example.test' })).expect(403);
    await viewer.post(`${base(owner)}/test`, conn()).expect(403);
    await viewer.patch(`${base(owner)}/${mb.id}`, { dailyLimit: 5 }).expect(403);
    await viewer.post(`${base(owner)}/${mb.id}/pause`).expect(403);
    await viewer.put(`${base(owner)}/${mb.id}/credentials`, { password: 'x' }).expect(403);
    await viewer.del(`${base(owner)}/${mb.id}`).expect(403);

    await member.post(`${base(owner)}/${mb.id}/pause`).expect(200);
    await member.del(`${base(owner)}/${mb.id}`).expect(200);
  });

  it('requires a signed-in session', async () => {
    const w = await workspaceFor(t);
    await t.agent().get(base(w)).expect(401);
  });
});

describe('tenant isolation', () => {
  it('treats another workspace as not existing, for every operation', async () => {
    const a = await workspaceFor(t, 'Alpha');
    const b = await workspaceFor(t, 'Beta');
    const mb = await connect(a);

    await b.get(base(a)).expect(404); // not a member of Alpha
    await b.post(base(a), conn({ email: 'x@example.test' })).expect(404);
    // Beta's own URL, Alpha's mailbox id:
    await b.get(`${base(b)}/${mb.id}`).expect(404);
    await b.patch(`${base(b)}/${mb.id}`, { dailyLimit: 1 }).expect(404);
    await b.post(`${base(b)}/${mb.id}/test`).expect(404);
    await b.post(`${base(b)}/${mb.id}/pause`).expect(404);
    await b.put(`${base(b)}/${mb.id}/credentials`, { password: PASS }).expect(404);
    await b.del(`${base(b)}/${mb.id}`).expect(404);

    expect((await a.get(`${base(a)}/${mb.id}`).expect(200)).body.data.dailyLimit).toBe(30); // untouched
    expect((await b.get(base(b)).expect(200)).body.data).toEqual([]);
  });
});

describe('keeping the server away from internal addresses', () => {
  it('refuses private, loopback and metadata addresses and non-mail ports when not in development mode', async () => {
    service.settings.relaxed = false;
    const w = await workspaceFor(t);
    const test = async (smtpHost: string, port = 587) => (await w.post(`${base(w)}/test`, conn({ smtp: { host: smtpHost, port, security: 'starttls' }, imap: { host: '10.0.0.5', port: 993, security: 'ssl' } })).expect(200)).body.data;

    for (const host of ['127.0.0.1', '169.254.169.254', '10.0.0.5', '192.168.1.10']) {
      const r = await test(host);
      expect(r.smtp.ok, host).toBe(false);
      expect(r.smtp.message, host).toMatch(/could not connect to/);
    }
    expect((await test('203.0.114.7', 5432)).smtp.message).toMatch(/not a standard SMTP port/);
    await w.post(base(w), conn({ smtp: { host: '127.0.0.1', port: smtp.port, security: 'starttls' } })).expect(400);
    expect(await t.prisma.mailbox.count()).toBe(0);
  });

  it('refuses a name that resolves to an internal address, without connecting to it', async () => {
    service.settings.relaxed = false;
    service.settings.resolver = async (host) => (host === 'imap.mixed.test' ? [{ address: '203.0.114.7', family: 4 }, { address: '192.168.0.9', family: 4 }] : [{ address: '10.1.2.3', family: 4 }]);
    const w = await workspaceFor(t);
    const r = (await w.post(`${base(w)}/test`, conn({ smtp: { host: 'smtp.sneaky.test', port: 587, security: 'starttls' }, imap: { host: 'imap.mixed.test', port: 993, security: 'ssl' } })).expect(200)).body.data;
    expect(r.smtp.message).toMatch(/could not connect to smtp\.sneaky\.test/);
    expect(r.imap.message).toMatch(/could not connect to imap\.mixed\.test/); // one internal address in the answer is enough
  });

  it('applies the same rules to a mailbox that is already saved', async () => {
    const w = await workspaceFor(t);
    const mb = await connect(w);
    service.settings.relaxed = false; // as if the saved settings pointed inside the network under the production rules
    const r = (await w.post(`${base(w)}/${mb.id}/test`).expect(200)).body.data;
    expect(r.result.ok).toBe(false);
    expect(r.result.smtp.message).toMatch(/not a standard SMTP port|could not connect to/); // refused before any connection was made
    expect(r.mailbox.status).toBe('error');
  });
});

describe('limits on connection attempts', () => {
  const distinct = (i: number) => conn({ smtp: { host: '127.0.0.1', port: smtp.port, security: 'starttls', username: `user${i}@example.test` }, imap: { host: '127.0.0.1', port: imap.port, security: 'ssl', username: `user${i}@example.test` } });

  it('limits how often one person can make the server connect out', async () => {
    const w = await workspaceFor(t);
    for (let i = 0; i < 12; i++) await w.post(`${base(w)}/test`, distinct(i)).expect(200);
    const res = await w.post(`${base(w)}/test`, distinct(99)).expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
  });

  it('limits guesses at any one account across everyone, so the endpoint cannot be used to guess a password', async () => {
    const a = await workspaceFor(t, 'Alpha');
    const b = await workspaceFor(t, 'Beta');
    const c = await workspaceFor(t, 'Gamma');
    for (let i = 0; i < 5; i++) await a.post(`${base(a)}/test`, conn({ password: `guess-${i}-aaaaaa` })).expect(200);
    for (let i = 0; i < 5; i++) await b.post(`${base(b)}/test`, conn({ password: `guess-${i}-bbbbbb` })).expect(200);
    // Ten tries at the same server and username in ten minutes is the limit, whoever makes them.
    const res = await c.post(`${base(c)}/test`, conn({ password: 'guess-last' })).expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    // A different account at the same server is unaffected.
    await c.post(`${base(c)}/test`, distinct(1)).expect(200);
  });

  it('is for people who verified their email', async () => {
    const owner = await workspaceFor(t);
    const mb = await connect(owner);
    const { signup } = await import('../../test/harness');
    const unverified = await signup(t, {}, { verify: false });
    const ws = (await unverified.post('/api/v1/workspaces', { name: 'Unverified Co' }).expect(201)).body.data.workspaces.find((x: { name: string }) => x.name === 'Unverified Co').id as string;
    const url = `/api/v1/workspaces/${ws}/mailboxes`;
    for (const path of [`${url}/test`, url]) {
      const res = await unverified.post(path, conn()).expect(403);
      expect(res.body.error.message).toMatch(/Verify your email/);
    }
    expect(await t.prisma.mailbox.count({ where: { workspaceId: ws } })).toBe(0);
    expect(mb.status).toBe('connected'); // a verified person in another workspace is unaffected
  });
});

describe('capacity', () => {
  it('stops at the most mailboxes a workspace may have', async () => {
    const w = await workspaceFor(t);
    const rows = Array.from({ length: 25 }, (_, i) => ({
      workspaceId: w.ws, email: `box${i}@example.test`, smtpHost: 'smtp.example.test', smtpPort: 587, smtpSecurity: 'starttls' as const, smtpUsername: `box${i}@example.test`,
      imapHost: 'imap.example.test', imapPort: 993, imapSecurity: 'ssl' as const, imapUsername: `box${i}@example.test`,
    }));
    await t.prisma.mailbox.createMany({ data: rows });
    const res = await w.post(base(w), conn()).expect(400);
    expect(res.body.error.message).toMatch(/up to 25 mailboxes/);
    // Removed mailboxes do not count.
    await t.prisma.mailbox.updateMany({ where: { workspaceId: w.ws, email: 'box0@example.test' }, data: { deletedAt: new Date() } });
    await w.post(base(w), conn()).expect(201);
  });

  it('queues no more than a few outbound operations at once, answering the rest with 503 instead of piling up', async () => {
    const gate = new OutboundGate(2);
    const release: (() => void)[] = [];
    const hold = () => gate.run(() => new Promise<void>((resolve) => { release.push(resolve); }));
    const first = hold();
    const second = hold();
    await expect(hold()).rejects.toMatchObject({ status: 503 });
    release.forEach((r) => r());
    await Promise.all([first, second]);
    await gate.run(async () => 'free again'); // the slots were given back
  });
});
