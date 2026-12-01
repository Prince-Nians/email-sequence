import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CryptoService } from '../../common/crypto.service';
import { startFakeMyOperator } from '../../test/fake-myoperator';
import { startFakeTwilio, type FakeTwilio } from '../../test/fake-twilio';
import { createTestApp, memberOf, signup, workspaceFor, type TestApp } from '../../test/harness';
import { ChannelConnectionsService } from './channel-connections.service';

const SID = `AC${'a1'.repeat(16)}`;
const TOKEN = 'b2c3'.repeat(8);
const NUMBER = '+15555550100';
const SID2 = `AC${'c3'.repeat(16)}`;
const TOKEN2 = 'd4e5'.repeat(8);
const MO = { apiKey: 'myop-api-key-0123456789abcdefghij', companyId: '0123456789abcdef', phoneNumberId: '1111111111111111', wabaId: '2222222222222222' };

let t: TestApp;
let fake: FakeTwilio;
let mo: Awaited<ReturnType<typeof startFakeMyOperator>>;
let service: ChannelConnectionsService;

beforeAll(async () => {
  t = await createTestApp();
  service = t.app.get(ChannelConnectionsService);
  mo = await startFakeMyOperator({
    accounts: [{ apiKey: MO.apiKey, companyId: MO.companyId, wabaId: MO.wabaId, phoneNumberId: MO.phoneNumberId, templates: [{ name: 'start_chat', text: 'Hi {{customer_name}}, thanks for your interest.' }, { name: 'sale_alert', category: 'marketing', language: 'en_US' }] }],
  });
  fake = await startFakeTwilio({
    accounts: {
      [SID]: { token: TOKEN, numbers: [{ number: NUMBER }, { number: '+15555550111', sms: false }] },
      [SID2]: { token: TOKEN2, type: 'Trial', numbers: [{ number: '+15555550122' }] },
      [`AC${'e5'.repeat(16)}`]: { token: TOKEN, status: 'suspended', numbers: [{ number: NUMBER }] },
    },
  });
});
afterAll(async () => { await fake.close(); await mo.close(); await t.app.close(); });
beforeEach(async () => {
  await t.reset();
  service.settings.twilioBase = fake.url;
  service.settings.myoperatorBase = mo.url;
  service.settings.timeoutMs = 3000;
  fake.mode = 'normal';
  fake.requests.length = 0;
  mo.mode = 'normal';
  mo.requests.length = 0;
  mo.sent.length = 0;
  mo.accounts[0]!.apiKey = MO.apiKey;
  fake.accounts[SID]!.token = TOKEN;
});

type W = Awaited<ReturnType<typeof workspaceFor>>;
const url = (w: W, rest = '') => `/api/v1/workspaces/${w.ws}/channels${rest}`;
const sms = (over: Record<string, unknown> = {}) => ({ accountSid: SID, authToken: TOKEN, phoneNumber: NUMBER, ...over });
const everything = (x: unknown) => JSON.stringify(x);

describe('connecting SMS (Twilio)', () => {
  it('checks the account and the number with Twilio, saves it, and shows only what is safe to show', async () => {
    const w = await workspaceFor(t);
    const res = await w.put(url(w, '/sms'), sms()).expect(200);
    expect(res.body.data).toMatchObject({ channel: 'sms', provider: 'twilio', status: 'connected', statusMessage: null, phoneNumber: NUMBER, accountHint: `AC…${SID.slice(-4)}` });
    expect(everything(res.body)).not.toContain(TOKEN);
    expect(everything(res.body)).not.toContain(SID);

    // Two read-only calls, each with a Basic login that Twilio accepted, and the token only ever in the login header.
    expect(fake.requests.map((r) => r.login)).toEqual(['ok', 'ok']);
    expect(fake.requests.every((r) => r.method === 'GET')).toBe(true);
    expect(fake.requests.map((r) => r.url).join('\n')).not.toContain(TOKEN);

    const list = (await w.get(url(w)).expect(200)).body.data;
    expect(list).toHaveLength(1);
    expect(everything(list)).not.toContain(TOKEN);
  });

  it('keeps the token encrypted and bound to its connection, and out of the database columns and the audit log', async () => {
    const w = await workspaceFor(t);
    await w.put(url(w, '/sms'), sms()).expect(200);
    const row = await t.prisma.channelConnection.findFirstOrThrow({ where: { workspaceId: w.ws }, include: { credential: true } });
    const crypto = t.app.get(CryptoService);
    expect(JSON.parse(crypto.open(row.credential!, `channel:${w.ws}:${row.id}`))).toEqual({ authToken: TOKEN });
    expect(() => crypto.open(row.credential!, `channel:${w.ws}:00000000-0000-4000-8000-000000000000`)).toThrow();
    const dump = await t.prisma.$queryRawUnsafe<{ t: string }[]>(`SELECT row_to_json(c)::text AS t FROM channel_connections c UNION ALL SELECT row_to_json(a)::text FROM audit_logs a`);
    expect(dump.map((r) => r.t).join('\n')).not.toContain(TOKEN);
    // The number and Account SID are not secret and are kept in the connection's settings; the audit log names neither.
    expect(row.config).toEqual({ accountSid: SID, phoneNumber: NUMBER });
    const audit = await t.prisma.$queryRawUnsafe<{ t: string }[]>(`SELECT row_to_json(a)::text AS t FROM audit_logs a`);
    expect(audit.map((r) => r.t).join('\n')).not.toMatch(new RegExp(`${NUMBER.replace('+', '\\+')}|${SID}`));
    expect(await t.prisma.auditLog.count({ where: { action: 'channel.connected' } })).toBe(1);
  });

  it('refuses a wrong token, saves nothing, and does not repeat what was typed', async () => {
    const w = await workspaceFor(t);
    const wrong = 'ffff'.repeat(8);
    const res = await w.put(url(w, '/sms'), sms({ authToken: wrong })).expect(400);
    expect(res.body.error.message).toMatch(/Nothing was saved/);
    expect(res.body.error.details.message).toMatch(/did not accept this Account SID and Auth Token/);
    expect(everything(res.body)).not.toContain(wrong);
    expect(await t.prisma.channelConnection.count()).toBe(0);
    expect(fake.requests.map((r) => r.login)).toEqual(['wrong']); // stopped at the first call
  });

  it('explains a number that is not on the account, one that cannot send SMS, a suspended account, and a trial account', async () => {
    const w = await workspaceFor(t);
    const notMine = await w.put(url(w, '/sms'), sms({ phoneNumber: '+15555550999' })).expect(400);
    expect(notMine.body.error.details.message).toMatch(/not on this Twilio account/);
    const noSms = await w.put(url(w, '/sms'), sms({ phoneNumber: '+15555550111' })).expect(400);
    expect(noSms.body.error.details.message).toMatch(/cannot send SMS/);
    const suspended = await w.put(url(w, '/sms'), sms({ accountSid: `AC${'e5'.repeat(16)}` })).expect(400);
    expect(suspended.body.error.details.message).toMatch(/account is suspended/);
    expect(await t.prisma.channelConnection.count()).toBe(0);

    const trial = await w.put(url(w, '/sms'), sms({ accountSid: SID2, authToken: TOKEN2, phoneNumber: '+15555550122' })).expect(200);
    expect(trial.body.data).toMatchObject({ status: 'connected' });
    expect(trial.body.data.statusMessage).toMatch(/trial account.*verified/);
  });

  it('rejects badly formed details before any call to Twilio, naming the field', async () => {
    const w = await workspaceFor(t);
    const res = await w.put(url(w, '/sms'), { accountSid: 'SK123', authToken: 'short', phoneNumber: '8159845508' }).expect(400);
    const fields = Object.fromEntries((res.body.error.details as { path: string; message: string }[]).map((d) => [d.path, d.message]));
    expect(fields.accountSid).toMatch(/starts with AC/);
    expect(fields.authToken).toMatch(/32 letters and digits/);
    expect(fields.phoneNumber).toMatch(/country code/);
    expect(fake.requests).toHaveLength(0);
  });

  it('says so, and saves nothing, when Twilio cannot be reached, is busy, answers nonsense, or redirects', async () => {
    const w = await workspaceFor(t);
    service.settings.twilioBase = 'http://127.0.0.1:1';
    expect((await w.put(url(w, '/sms'), sms()).expect(400)).body.error.details.message).toMatch(/could not reach Twilio/);
    service.settings.twilioBase = fake.url;
    fake.mode = 'busy';
    expect((await w.put(url(w, '/sms'), sms()).expect(400)).body.error.details.message).toMatch(/could not answer right now/);
    fake.mode = 'error';
    expect((await w.put(url(w, '/sms'), sms()).expect(400)).body.error.details.message).toMatch(/could not answer right now/);
    fake.mode = 'garbage';
    expect((await w.put(url(w, '/sms'), sms()).expect(400)).body.error.details.message).toMatch(/could not read/);
    fake.mode = 'huge';
    expect((await w.put(url(w, '/sms'), sms()).expect(400)).body.error.details.message).toMatch(/could not read/);
    fake.mode = 'redirect';
    expect((await w.put(url(w, '/sms'), sms()).expect(400)).body.error.details.message).toMatch(/could not reach Twilio/);
    expect(await t.prisma.channelConnection.count()).toBe(0);
  });

  it('connecting again replaces the details on the same connection', async () => {
    const w = await workspaceFor(t);
    await w.put(url(w, '/sms'), sms()).expect(200);
    const trial = await w.put(url(w, '/sms'), sms({ accountSid: SID2, authToken: TOKEN2, phoneNumber: '+15555550122' })).expect(200);
    expect(trial.body.data.accountHint).toBe(`AC…${SID2.slice(-4)}`);
    expect(await t.prisma.channelConnection.count()).toBe(1);
    expect(await t.prisma.channelCredential.count()).toBe(1);
    expect(await t.prisma.auditLog.count({ where: { action: 'channel.reconnected' } })).toBe(1);
  });
});

describe('connecting WhatsApp (MyOperator)', () => {
  it('checks the account with a read-only look at its phone numbers, saves the details encrypted, and shows the key nowhere', async () => {
    const w = await workspaceFor(t);
    const res = await w.put(url(w, '/whatsapp'), MO).expect(200);
    expect(res.body.data).toMatchObject({ channel: 'whatsapp', provider: 'myoperator', status: 'connected', statusMessage: null, accountHint: '…cdef', phoneNumber: null });
    expect(res.body.data.lastCheckedAt).toBeTruthy();
    expect(everything(res.body)).not.toContain(MO.apiKey);

    // One GET, logged in as MyOperator documents it, with the key only in the header and the WABA id in the query.
    expect(mo.requests).toHaveLength(1);
    expect(mo.requests[0]).toMatchObject({ method: 'GET', login: 'ok' });
    expect(mo.requests[0]!.url).toMatch(/^\/chat\/phonenumbers\?.*waba_id=2222222222222222/);
    expect(mo.requests.map((r) => r.url).join('\n')).not.toContain(MO.apiKey);
    expect(mo.sent).toHaveLength(0);

    const row = await t.prisma.channelConnection.findFirstOrThrow({ where: { workspaceId: w.ws }, include: { credential: true } });
    expect(JSON.parse(t.app.get(CryptoService).open(row.credential!, `channel:${w.ws}:${row.id}`))).toEqual({ apiKey: MO.apiKey });
    expect(row.config).toEqual({ companyId: MO.companyId, phoneNumberId: MO.phoneNumberId, wabaId: MO.wabaId });
    const dump = await t.prisma.$queryRawUnsafe<{ t: string }[]>(`SELECT row_to_json(c)::text AS t FROM channel_connections c UNION ALL SELECT row_to_json(a)::text FROM audit_logs a`);
    expect(dump.map((r) => r.t).join('\n')).not.toContain(MO.apiKey);
  });

  it('refuses, and saves nothing, for a wrong key, a wrong company id, or a phone number or WABA id that is not on the account', async () => {
    const w = await workspaceFor(t);
    const wrongKey = await w.put(url(w, '/whatsapp'), { ...MO, apiKey: 'wrong-key-0123456789abcdefghij' }).expect(400);
    expect(wrongKey.body.error.details.message).toMatch(/did not accept this API key and company id/);
    expect(everything(wrongKey.body)).not.toContain('wrong-key-0123456789abcdefghij');
    expect((await w.put(url(w, '/whatsapp'), { ...MO, companyId: 'othercompany1' }).expect(400)).body.error.details.message).toMatch(/did not accept this API key and company id/);
    expect((await w.put(url(w, '/whatsapp'), { ...MO, phoneNumberId: '99999999' }).expect(400)).body.error.details.message).toMatch(/could not find that phone number id under that WABA id/);
    expect((await w.put(url(w, '/whatsapp'), { ...MO, wabaId: '99999999' }).expect(400)).body.error.details.message).toMatch(/could not find that phone number id under that WABA id/);
    expect(await t.prisma.channelConnection.count()).toBe(0);
  });

  it('saves but says "not confirmed" when MyOperator accepts the login and answers in a way this app did not expect', async () => {
    const w = await workspaceFor(t);
    mo.mode = 'oddList';
    const odd = await w.put(url(w, '/whatsapp'), MO).expect(200);
    expect(odd.body.data).toMatchObject({ status: 'saved', lastCheckedAt: null });
    expect(odd.body.data.statusMessage).toMatch(/did not expect.*could not be confirmed/);
    mo.mode = 'garbage';
    const garbage = await w.put(url(w, '/whatsapp'), MO).expect(200);
    expect(garbage.body.data.status).toBe('saved');
    mo.mode = 'huge';
    expect((await w.put(url(w, '/whatsapp'), MO).expect(200)).body.data.status).toBe('saved');
    expect(await t.prisma.channelConnection.count()).toBe(1);
  });

  it('saves nothing when MyOperator cannot be reached, is busy, or redirects', async () => {
    const w = await workspaceFor(t);
    service.settings.myoperatorBase = 'http://127.0.0.1:1';
    expect((await w.put(url(w, '/whatsapp'), MO).expect(400)).body.error.details.message).toMatch(/could not reach MyOperator/);
    service.settings.myoperatorBase = mo.url;
    mo.mode = 'busy';
    expect((await w.put(url(w, '/whatsapp'), MO).expect(400)).body.error.details.message).toMatch(/could not answer right now/);
    mo.mode = 'error';
    expect((await w.put(url(w, '/whatsapp'), MO).expect(400)).body.error.details.message).toMatch(/could not answer right now/);
    mo.mode = 'redirect';
    expect((await w.put(url(w, '/whatsapp'), MO).expect(400)).body.error.details.message).toMatch(/could not reach MyOperator/);
    expect(await t.prisma.channelConnection.count()).toBe(0);
  });

  it('rejects malformed details naming the field, before any call to MyOperator', async () => {
    const w = await workspaceFor(t);
    const bad = await w.put(url(w, '/whatsapp'), { ...MO, apiKey: 'short', phoneNumberId: 'abc' }).expect(400);
    expect((bad.body.error.details as { path: string }[]).map((d) => d.path).sort()).toEqual(['apiKey', 'phoneNumberId']);
    expect(mo.requests).toHaveLength(0);
  });

  it('re-checks with the stored key, and shows when MyOperator stops accepting it', async () => {
    const w = await workspaceFor(t);
    await w.put(url(w, '/whatsapp'), MO).expect(200);
    mo.requests.length = 0;
    const ok = await w.post(url(w, '/whatsapp/check')).expect(200);
    expect(ok.body.data.result.ok).toBe(true);
    expect(ok.body.data.connection.status).toBe('connected');
    expect(mo.requests[0]).toMatchObject({ login: 'ok' });
    mo.accounts[0]!.apiKey = 'regenerated-key-0123456789abcdef'; // the key was regenerated in the MyOperator panel
    const bad = await w.post(url(w, '/whatsapp/check')).expect(200);
    expect(bad.body.data.result.ok).toBe(false);
    expect(bad.body.data.connection).toMatchObject({ status: 'error' });
    expect(bad.body.data.connection.statusMessage).toMatch(/did not accept this API key/);
  });
});

describe('WhatsApp templates and test messages', () => {
  const tpl = (over: Record<string, unknown> = {}) => ({ countryCode: '91', number: '7011069829', mode: 'template', templateName: 'start_chat', language: 'en', variables: 'customer_name: {{first_name|there}}', confirmed: true, ...over });
  const connected = async () => { const w = await workspaceFor(t); await w.put(url(w, '/whatsapp'), MO).expect(200); mo.requests.length = 0; return w; };

  it('lists the approved templates for people who build campaigns, with their text', async () => {
    const owner = await connected();
    const member = await memberOf(t, owner, 'member');
    const viewer = await memberOf(t, owner, 'viewer');
    const res = await member.get(url(owner, '/whatsapp/templates')).expect(200);
    expect(res.body.data).toEqual([
      { name: 'start_chat', language: 'en', category: 'utility', bodyText: 'Hi {{customer_name}}, thanks for your interest.' },
      { name: 'sale_alert', language: 'en_US', category: 'marketing', bodyText: 'Hello' },
    ]);
    expect(mo.requests[0]!.url).toMatch(/waba_template_status=approved/);
    await viewer.get(url(owner, '/whatsapp/templates')).expect(403);
    expect(everything(res.body)).not.toContain(MO.apiKey);
  });

  it('is not available without a connection, with one that needs attention, or when MyOperator is down', async () => {
    const w = await workspaceFor(t);
    await w.get(url(w, '/whatsapp/templates')).expect(404);
    await w.post(url(w, '/whatsapp/test'), tpl()).expect(404);
    await w.put(url(w, '/whatsapp'), MO).expect(200);
    mo.mode = 'busy';
    expect((await w.get(url(w, '/whatsapp/templates')).expect(503)).body.error.message).toMatch(/could not answer right now/);
    mo.mode = 'normal';
    mo.accounts[0]!.apiKey = 'regenerated-key-0123456789abcdef';
    await w.post(url(w, '/whatsapp/check')).expect(200); // now the connection is in error
    await w.get(url(w, '/whatsapp/templates')).expect(409);
    const res = await w.post(url(w, '/whatsapp/test'), tpl()).expect(409);
    expect(res.body.error.message).toMatch(/needs attention/);
    expect(mo.sent).toHaveLength(0);
  });

  it('sends a template to the number as MyOperator documents it, filled in for a sample lead, and says what happened', async () => {
    const w = await connected();
    const res = await w.post(url(w, '/whatsapp/test'), tpl()).expect(200);
    expect(res.body.data).toEqual({ ok: true, messageId: 'wamid.FAKE1' });
    expect(mo.sent).toEqual([{ to: '917011069829', phoneNumberId: MO.phoneNumberId, data: { type: 'template', language: 'en', context: { template_name: 'start_chat', language: 'en', body: { customer_name: 'Alex' } } } }]);
    expect(mo.requests.at(-1)).toMatchObject({ method: 'POST', url: '/chat/messages', login: 'ok' });
    expect(everything(res.body)).not.toContain(MO.apiKey);
    // The audit log records that a test went out, and neither the number nor the key.
    const audit = await t.prisma.$queryRawUnsafe<{ t: string }[]>(`SELECT row_to_json(a)::text AS t FROM audit_logs a WHERE action = 'channel.test_sent'`);
    expect(audit).toHaveLength(1);
    expect(audit[0]!.t).not.toMatch(/7011069829|917011069829|myop-api-key/);
  });

  it('fills the variables from a chosen real lead, and sends a template with no variables without a body', async () => {
    const w = await connected();
    const lead = (await w.post(`/api/v1/workspaces/${w.ws}/leads`, { email: 'dana@lead.example', firstName: 'Dana' }).expect(201)).body.data;
    await w.post(url(w, '/whatsapp/test'), tpl({ leadId: lead.id })).expect(200);
    expect(mo.sent[0]!.data.context.body).toEqual({ customer_name: 'Dana' });
    await w.post(url(w, '/whatsapp/test'), tpl({ variables: undefined, number: '7011069830' })).expect(200);
    expect(mo.sent[1]!.data.context).toEqual({ template_name: 'start_chat', language: 'en' });
    await w.post(url(w, '/whatsapp/test'), tpl({ leadId: '00000000-0000-4000-8000-000000000000', number: '7011069831' })).expect(404);
  });

  it('refuses a variable with no value and no fallback, or one that does not exist, and sends nothing', async () => {
    const w = await connected();
    const lead = (await w.post(`/api/v1/workspaces/${w.ws}/leads`, { email: 'nofirst@lead.example' }).expect(201)).body.data;
    const missing = await w.post(url(w, '/whatsapp/test'), tpl({ leadId: lead.id, variables: 'customer_name: {{first_name}}' })).expect(400);
    expect(missing.body.error.message).toMatch(/\{\{first_name\}\} has no value for this lead and no fallback/);
    const unknown = await w.post(url(w, '/whatsapp/test'), tpl({ variables: 'customer_name: {{nickname|x}}' })).expect(400);
    expect(unknown.body.error.message).toMatch(/\{\{nickname\}\} is not a variable/);
    expect(mo.sent).toHaveLength(0);
  });

  it('sends plain text for people who wrote to the business in the last 24 hours, and says why when MyOperator refuses it', async () => {
    const w = await connected();
    const ok = await w.post(url(w, '/whatsapp/test'), { countryCode: '91', number: '7011069829', mode: 'text', message: 'Hello {{first_name|there}}!', confirmed: true }).expect(200);
    expect(ok.body.data.ok).toBe(true);
    expect(mo.sent[0]!.data).toEqual({ type: 'text', context: { body: 'Hello Alex!', preview_url: false } });
    mo.mode = 'closedWindow';
    const closed = await w.post(url(w, '/whatsapp/test'), { countryCode: '91', number: '7011069830', mode: 'text', message: 'Hello', confirmed: true }).expect(200);
    expect(closed.body.data.ok).toBe(false);
    expect(closed.body.data.message).toMatch(/wrote to your WhatsApp number in the last 24 hours.*approved template/);
  });

  it("reports MyOperator's refusals in words, with its code when it has one", async () => {
    const w = await connected();
    const noTemplate = await w.post(url(w, '/whatsapp/test'), tpl({ templateName: 'not_mine' })).expect(200);
    expect(noTemplate.body.data).toMatchObject({ ok: false, message: expect.stringMatching(/could not find that template in this account/) });
    mo.mode = 'noBalance';
    const balance = await w.post(url(w, '/whatsapp/test'), tpl({ number: '7011069830' })).expect(200);
    expect(balance.body.data).toMatchObject({ ok: false, code: 'CHAT_4001', message: expect.stringMatching(/balance is too low/) });
    mo.mode = 'busy';
    expect((await w.post(url(w, '/whatsapp/test'), tpl({ number: '7011069831' })).expect(200)).body.data).toMatchObject({ ok: false, message: expect.stringMatching(/could not answer right now/) });
    expect(await t.prisma.auditLog.count({ where: { action: 'channel.test_failed' } })).toBe(3);
  });

  it('needs the person to confirm the number is theirs or agreed, and a template or a message, and sends nothing otherwise', async () => {
    const w = await connected();
    const res = await w.post(url(w, '/whatsapp/test'), tpl({ confirmed: false })).expect(400);
    expect(JSON.stringify(res.body.error.details)).toMatch(/Confirm that this person agreed/);
    await w.post(url(w, '/whatsapp/test'), tpl({ confirmed: undefined })).expect(400);
    await w.post(url(w, '/whatsapp/test'), tpl({ templateName: undefined })).expect(400);
    await w.post(url(w, '/whatsapp/test'), tpl({ countryCode: '+91' })).expect(400);
    expect(mo.sent).toHaveLength(0);
  });

  it('is for admins and owners with a verified email, and each workspace only ever uses its own connection', async () => {
    const owner = await connected();
    const admin = await memberOf(t, owner, 'admin');
    const member = await memberOf(t, owner, 'member');
    const viewer = await memberOf(t, owner, 'viewer');
    for (const who of [member, viewer]) await who.post(url(owner, '/whatsapp/test'), tpl()).expect(403);
    await admin.post(url(owner, '/whatsapp/test'), tpl()).expect(200);

    const other = await workspaceFor(t, 'Other Co'); // no WhatsApp of its own, so it cannot use the owner's
    await other.post(url(other, '/whatsapp/test'), tpl({ number: '7011069830' })).expect(404);
    await other.post(url(owner, '/whatsapp/test'), tpl({ number: '7011069830' })).expect(404);
    expect(mo.sent).toHaveLength(1);

    const unverified = await signup(t, {}, { verify: false });
    const ws = (await unverified.post('/api/v1/workspaces', { name: 'Unverified Co' }).expect(201)).body.data.workspaces.find((x: { name: string }) => x.name === 'Unverified Co').id as string;
    await unverified.put(`/api/v1/workspaces/${ws}/channels/whatsapp`, MO).expect(403);
  });

  it('limits tests to 3 an hour to one number, and 10 attempts an hour for a workspace (a refused attempt counts too)', async () => {
    const w = await connected();
    for (let i = 0; i < 3; i++) await w.post(url(w, '/whatsapp/test'), tpl()).expect(200);
    await w.post(url(w, '/whatsapp/test'), tpl()).expect(429); // the fourth to the same number: refused, and still one of the workspace's ten
    for (let i = 0; i < 6; i++) await w.post(url(w, '/whatsapp/test'), tpl({ number: `70110698${30 + i}` })).expect(200);
    await w.post(url(w, '/whatsapp/test'), tpl({ number: '7011069899' })).expect(429);
    expect(mo.sent).toHaveLength(9);
  });
});

describe('checking, listing and removing', () => {
  it('re-checks a saved Twilio connection with its stored token and records the answer, and shows when it stops working', async () => {
    const w = await workspaceFor(t);
    await w.put(url(w, '/sms'), sms()).expect(200);
    fake.requests.length = 0;
    const ok = await w.post(url(w, '/sms/check')).expect(200);
    expect(ok.body.data.result.ok).toBe(true);
    expect(ok.body.data.connection.status).toBe('connected');
    expect(fake.requests.map((r) => r.login)).toEqual(['ok', 'ok']);

    fake.accounts[SID]!.token = 'f0f0'.repeat(8); // the token was changed in the Twilio console
    const bad = await w.post(url(w, '/sms/check')).expect(200);
    expect(bad.body.data.result.ok).toBe(false);
    expect(bad.body.data.connection).toMatchObject({ status: 'error' });
    expect(bad.body.data.connection.statusMessage).toMatch(/did not accept this Account SID and Auth Token/);
    expect((await w.get(url(w)).expect(200)).body.data[0].status).toBe('error'); // kept, so it can be fixed
  });

  it('removes the connection and its stored token at once, once', async () => {
    const w = await workspaceFor(t);
    await w.put(url(w, '/sms'), sms()).expect(200);
    await w.del(url(w, '/sms')).expect(200);
    expect(await t.prisma.channelConnection.count()).toBe(0);
    expect(await t.prisma.channelCredential.count()).toBe(0);
    expect((await w.get(url(w)).expect(200)).body.data).toEqual([]);
    await w.del(url(w, '/sms')).expect(404);
    await w.post(url(w, '/sms/check')).expect(404);
    expect(await t.prisma.auditLog.count({ where: { action: 'channel.removed' } })).toBe(1);
  });

  it('knows only the channels it has: anything else is not found', async () => {
    const w = await workspaceFor(t);
    for (const c of ['email', 'linkedin', '__proto__', 'constructor']) {
      await w.post(url(w, `/${c}/check`)).expect(404);
      await w.del(url(w, `/${c}`)).expect(404);
    }
  });
});

describe('who may do what', () => {
  it('lets every role see whether a channel is connected, and only admins and owners connect, check or remove one', async () => {
    const owner = await workspaceFor(t);
    const admin = await memberOf(t, owner, 'admin');
    const member = await memberOf(t, owner, 'member');
    const viewer = await memberOf(t, owner, 'viewer');
    await owner.put(url(owner, '/sms'), sms()).expect(200);
    for (const who of [viewer, member, admin, owner]) expect((await who.get(url(owner)).expect(200)).body.data).toHaveLength(1);
    for (const who of [viewer, member]) {
      await who.put(url(owner, '/sms'), sms()).expect(403);
      await who.put(url(owner, '/whatsapp'), MO).expect(403);
      await who.post(url(owner, '/sms/check')).expect(403);
      await who.del(url(owner, '/sms')).expect(403);
    }
    await admin.post(url(owner, '/sms/check')).expect(200);
    await admin.put(url(owner, '/whatsapp'), MO).expect(200);
    await admin.del(url(owner, '/whatsapp')).expect(200);
  });

  it('keeps one workspace out of another: not visible, not checkable, not removable, and each has its own', async () => {
    const a = await workspaceFor(t);
    const b = await workspaceFor(t, 'Other Co');
    await a.put(url(a, '/sms'), sms()).expect(200);
    await b.get(url(a)).expect(404);
    await b.put(url(a, '/sms'), sms()).expect(404);
    await b.post(url(a, '/sms/check')).expect(404);
    await b.del(url(a, '/sms')).expect(404);
    expect((await b.get(url(b)).expect(200)).body.data).toEqual([]);
    await b.post(url(b, '/sms/check')).expect(404); // B has no connection of its own to check
    await b.put(url(b, '/sms'), sms({ accountSid: SID2, authToken: TOKEN2, phoneNumber: '+15555550122' })).expect(200);
    expect((await a.get(url(a)).expect(200)).body.data[0].accountHint).toBe(`AC…${SID.slice(-4)}`);
    await t.agent().get(url(a)).expect(401);
  });

  it('is for people who verified their email', async () => {
    const unverified = await signup(t, {}, { verify: false });
    const ws = (await unverified.post('/api/v1/workspaces', { name: 'Unverified Co' }).expect(201)).body.data.workspaces.find((x: { name: string }) => x.name === 'Unverified Co').id as string;
    const res = await unverified.put(`/api/v1/workspaces/${ws}/channels/sms`, sms()).expect(403);
    expect(res.body.error.message).toMatch(/Verify your email/);
    expect(fake.requests).toHaveLength(0);
  });
});

describe('limits', () => {
  it('limits how many checks one person can run a minute', async () => {
    const w = await workspaceFor(t);
    const guess = (i: number) => sms({ accountSid: `AC${i.toString(16).padStart(32, '0')}`, authToken: 'ffff'.repeat(8) }); // a different account each time, so only the per-person limit applies
    for (let i = 0; i < 12; i++) await w.put(url(w, '/sms'), guess(i)).expect(400);
    await w.put(url(w, '/sms'), guess(12)).expect(429);
  });

  it('limits guesses at one Twilio account across everyone, so the endpoint cannot be used to guess its token', async () => {
    const owner = await workspaceFor(t);
    const other = await memberOf(t, owner, 'admin');
    for (let i = 0; i < 5; i++) {
      await owner.put(url(owner, '/sms'), sms({ authToken: 'ffff'.repeat(8) })).expect(400);
      await other.put(url(owner, '/sms'), sms({ authToken: 'eeee'.repeat(8) })).expect(400);
    }
    await owner.put(url(owner, '/sms'), sms()).expect(429); // the correct token is refused too: the account has had its ten tries
    expect(fake.requests.length).toBe(10);
  });
});
