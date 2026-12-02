import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, memberOf, workspaceFor, type TestApp } from '../../test/harness';
import { parseMessage, startFakeImap, startSmtp, type TestServer } from '../../test/mail-servers';
import { MailboxesService } from './mailboxes.service';

const USER = 'sender@example.test';
const PASS = 'send-test-app-password-5521';

let t: TestApp;
let smtp: Awaited<ReturnType<typeof startSmtp>>;
let imap: Awaited<ReturnType<typeof startFakeImap>>;
let service: MailboxesService;
const servers: TestServer[] = [];

beforeAll(async () => {
  t = await createTestApp();
  service = t.app.get(MailboxesService);
  service.settings.timeoutMs = 3000;
  smtp = await startSmtp({ username: USER, password: PASS, rejectRecipients: ['refused@example.test'] });
  imap = await startFakeImap({ username: USER, password: PASS });
  servers.push(smtp, imap);
});
afterAll(async () => { await Promise.all(servers.map((s) => s.close())); await t.app.close(); });
beforeEach(async () => { await t.reset(); smtp.messages.length = 0; });
afterEach(() => { service.settings.relaxed = true; });

type W = Awaited<ReturnType<typeof workspaceFor>>;
const mb = (w: W) => `/api/v1/workspaces/${w.ws}/mailboxes`;
const connect = async (w: W, over: Record<string, unknown> = {}) => (await w.post(mb(w), {
  email: USER, password: PASS, fromName: 'Sender Name',
  smtp: { host: '127.0.0.1', port: smtp.port, security: 'starttls' }, imap: { host: '127.0.0.1', port: imap.port, security: 'ssl' }, ...over,
}).expect(201)).body.data;
const send = (w: W, id: string, body: Record<string, unknown>) => w.post(`${mb(w)}/${id}/send-test`, { to: w.user.email, subject: 'Hello {{first_name|there}}', body: 'Hi {{first_name|there}} at {{company|your company}}.', ...body });

describe('sending a test email through a mailbox', () => {
  it('delivers one labelled test message to the person asking, rendered for a sample lead', async () => {
    const w = await workspaceFor(t);
    const m = await connect(w);
    const res = await send(w, m.id, {}).expect(200);
    expect(res.body.data).toMatchObject({ ok: true, to: w.user.email, subject: '[Test] Hello Alex' });
    expect(res.body.data.messageId).toBeTruthy();

    expect(smtp.messages).toHaveLength(1);
    const got = smtp.messages[0]!;
    const msg = parseMessage(got.raw);
    expect(got.envelopeFrom).toBe(USER);
    expect(got.envelopeTo).toEqual([w.user.email]);
    expect(msg.subject).toBe('[Test] Hello Alex');
    expect(msg.from).toContain('Sender Name');
    expect(msg.from).toContain(USER);
    expect(msg.headers['x-niansmail-test']).toBe('1');
    expect(msg.text).toContain('Hi Alex at Acme Co.');
    expect(msg.text).toMatch(/This is a test message from NiansMail/);
    expect(got.raw).not.toContain(PASS);
    expect(JSON.stringify(res.body)).not.toContain(PASS);
  });

  it('renders with a real lead when one is chosen, and uses fallbacks for what the lead lacks', async () => {
    const w = await workspaceFor(t);
    const m = await connect(w);
    const lead = (await w.post(`/api/v1/workspaces/${w.ws}/leads`, { email: 'dana@lead.example', firstName: 'Dana' }).expect(201)).body.data;
    await send(w, m.id, { leadId: lead.id }).expect(200);
    const msg = parseMessage(smtp.messages[0]!.raw);
    expect(msg.subject).toBe('[Test] Hello Dana');
    expect(msg.text).toContain('Hi Dana at your company.');
    await send(w, m.id, { leadId: '00000000-0000-4000-8000-000000000000' }).expect(404);
    expect(smtp.messages).toHaveLength(1);
  });

  it('refuses to send a message with a variable that has no value and no fallback, or that does not exist, and sends nothing', async () => {
    const w = await workspaceFor(t);
    const m = await connect(w);
    const lead = (await w.post(`/api/v1/workspaces/${w.ws}/leads`, { email: 'nofirst@lead.example' }).expect(201)).body.data;
    const missing = await send(w, m.id, { leadId: lead.id, subject: 'Hi {{first_name}}', body: 'x' }).expect(400);
    expect(missing.body.error.message).toMatch(/\{\{first_name\}\} has no value for this lead and no fallback/);
    const unknown = await send(w, m.id, { body: 'Hello {{nickname|x}}' }).expect(400);
    expect(unknown.body.error.message).toMatch(/\{\{nickname\}\} is not a variable/);
    expect(smtp.messages).toHaveLength(0);
  });

  it('sends to the mailbox itself and to people in the workspace freely, and to anyone else only once the person confirms', async () => {
    const owner = await workspaceFor(t);
    const m = await connect(owner);
    const teammate = await memberOf(t, owner, 'member');
    // Without the confirmation, an outside address is refused, in words that say what to do.
    const refused = await send(owner, m.id, { to: 'stranger@elsewhere.example' }).expect(400);
    expect(refused.body.error.message).toMatch(/tick the box to confirm/);
    await send(owner, m.id, { to: 'Someone.Else@Example.com' }).expect(400);
    await send(owner, m.id, { to: 'stranger@elsewhere.example', confirmed: false }).expect(400);
    expect(smtp.messages).toHaveLength(0);

    await send(owner, m.id, { to: teammate.user.email }).expect(200);
    await send(owner, m.id, { to: USER }).expect(200);
    expect(smtp.messages.map((x) => x.envelopeTo[0])).toEqual([teammate.user.email, USER]);

    // With it, any single address works, in any letter case; a person from another workspace is just another outside address.
    const other = await workspaceFor(t, 'Elsewhere');
    await send(owner, m.id, { to: other.user.email, confirmed: true }).expect(200);
    await send(owner, m.id, { to: 'Prince@Nians.example', confirmed: true }).expect(200);
    expect(smtp.messages.at(-1)!.envelopeTo).toEqual(['prince@nians.example']);
    const msg = parseMessage(smtp.messages.at(-1)!.raw);
    expect(msg.subject).toMatch(/^\[Test\] /);
    expect(msg.headers['x-niansmail-test']).toBe('1');
    expect(msg.text).toMatch(/This is a test message from NiansMail/);
    expect(msg.text).not.toMatch(/sent only to you/);
  });

  it('limits outside addresses to 3 an hour each and 20 an hour for the workspace, and records them without the address', async () => {
    const w = await workspaceFor(t);
    const m = await connect(w);
    for (let i = 0; i < 3; i++) await send(w, m.id, { to: 'same@elsewhere.example', confirmed: true }).expect(200);
    const fourth = await send(w, m.id, { to: 'same@elsewhere.example', confirmed: true }).expect(429);
    expect(fourth.body.error.code).toBe('RATE_LIMITED');
    // The refused fourth attempt counted too: 4 of the workspace's 20.
    for (let i = 0; i < 16; i++) await send(w, m.id, { to: `person${i}@elsewhere.example`, confirmed: true }).expect(200);
    await send(w, m.id, { to: 'one-more@elsewhere.example', confirmed: true }).expect(429);
    // Your own address and teammates are not counted against the outside limits.
    await send(w, m.id, { to: w.user.email }).expect(200);
    const rows = await t.prisma.$queryRawUnsafe<{ t: string }[]>(`SELECT row_to_json(a)::text AS t FROM audit_logs a WHERE action LIKE 'mailbox.test%'`);
    expect(rows.map((r) => r.t).join('\n')).not.toContain('elsewhere.example');
    expect(rows.some((r) => r.t.includes('"toOutside": true') || r.t.includes('"toOutside":true'))).toBe(true);
  });

  it('refuses control characters in the subject, so a header cannot be added', async () => {
    const w = await workspaceFor(t);
    const m = await connect(w);
    await send(w, m.id, { subject: 'Hello\r\nBcc: victim@example.com' }).expect(400);
    await send(w, m.id, { to: `a@b.co\r\nBcc: victim@example.com` }).expect(400);
    expect(smtp.messages).toHaveLength(0);
  });

  it('is for members and above, not viewers or other workspaces, and not for a paused mailbox', async () => {
    const owner = await workspaceFor(t);
    const m = await connect(owner);
    const viewer = await memberOf(t, owner, 'viewer');
    const member = await memberOf(t, owner, 'member');
    await send(viewer, m.id, { to: viewer.user.email }).expect(403);
    await send(member, m.id, { to: member.user.email }).expect(200);

    const outsider = await workspaceFor(t, 'Outsider');
    await send(outsider, m.id, { to: outsider.user.email }).expect(404); // Outsider's own URL, someone else's mailbox id
    await outsider.post(`${mb(owner)}/${m.id}/send-test`, { to: outsider.user.email, subject: 'x', body: 'y' }).expect(404);

    await owner.post(`${mb(owner)}/${m.id}/pause`).expect(200);
    const paused = await send(owner, m.id, {}).expect(409);
    expect(paused.body.error.message).toMatch(/paused/);
    expect(smtp.messages).toHaveLength(1);
  });

  it('reports a server that refuses the recipient, with the server\'s own words', async () => {
    // The refused address is this mailbox's own address (so it passes the recipient rule); it logs in with a different username.
    const w = await workspaceFor(t);
    const m = await connect(w, { email: 'refused@example.test', smtp: { host: '127.0.0.1', port: smtp.port, security: 'starttls', username: USER }, imap: { host: '127.0.0.1', port: imap.port, security: 'ssl', username: USER } });
    const res = await w.post(`${mb(w)}/${m.id}/send-test`, { to: 'refused@example.test', subject: 'x', body: 'y' }).expect(200);
    expect(res.body.data).toMatchObject({ ok: false, message: 'The mail server refused the recipient address.' });
    expect(res.body.data.detail).toMatch(/user unknown/i);
    expect(smtp.messages).toHaveLength(0);
  });

  it('reports a server that is down in words, with the status 200 the screen reads', async () => {
    const w = await workspaceFor(t);
    const own = await startSmtp({ username: USER, password: PASS });
    const m = await connect(w, { smtp: { host: '127.0.0.1', port: own.port, security: 'starttls' } });
    await own.close();
    const res = await send(w, m.id, {}).expect(200);
    expect(res.body.data.ok).toBe(false);
    expect(res.body.data.message).toMatch(/refused the connection/);
  });

  it('applies the address and port rules to sending too', async () => {
    const w = await workspaceFor(t);
    const m = await connect(w);
    service.settings.relaxed = false; // as if the saved settings pointed inside the network under production rules
    const res = await send(w, m.id, {}).expect(200);
    expect(res.body.data.ok).toBe(false);
    expect(res.body.data.message).toMatch(/not a standard SMTP port|private or internal/);
    expect(smtp.messages).toHaveLength(0);
  });

  it('limits how many test emails one person can send an hour, and records each send without addresses', async () => {
    const w = await workspaceFor(t);
    const m = await connect(w);
    for (let i = 0; i < 30; i++) await send(w, m.id, {}).expect(200);
    const res = await send(w, m.id, {}).expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(await t.prisma.auditLog.count({ where: { action: 'mailbox.test_sent' } })).toBe(30);
    const rows = await t.prisma.$queryRawUnsafe<{ t: string }[]>(`SELECT row_to_json(a)::text AS t FROM audit_logs a WHERE action LIKE 'mailbox.test%'`);
    expect(rows.map((r) => r.t).join('\n')).not.toContain(w.user.email);
  });
});
