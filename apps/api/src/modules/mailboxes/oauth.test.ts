import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../../common/config';
import { CryptoService } from '../../common/crypto.service';
import { createTestApp, memberOf, signup, workspaceFor, type TestApp } from '../../test/harness';
import { startFakeOAuth, type FakeOAuth } from '../../test/fake-oauth';
import { parseMessage, startFakeImap, startSmtp, type TestServer } from '../../test/mail-servers';
import { MailboxesService } from './mailboxes.service';
import { OAuthClient } from './oauth-client';
import type { OAuthResult } from '@niansmail/shared';
import { newNonce, pkceChallenge, pkceVerifier, signResult, signState, STATE_TTL_MS, verifyResult } from './oauth-state';

const CLIENT = { id: 'test-client-id', secret: 'test-client-secret-never-in-a-url' };
const ACCOUNTS = {
  'alex@gmail.test': { name: 'Alex Gmail' },
  'sam@outlook.test': { name: 'Sam Outlook' },
  'nomail@gmail.test': { withoutMailScope: true },
  'norefresh@gmail.test': { noRefreshToken: true },
  'unverified@gmail.test': { unverified: true },
  'blocked@gmail.test': {},
  'pw@gmail.test': {},
};
const WEB = 'http://localhost:3100';

let t: TestApp;
let fake: FakeOAuth;
let smtp: Awaited<ReturnType<typeof startSmtp>>;
let imap: Awaited<ReturnType<typeof startFakeImap>>;
let oauth: OAuthClient;
let mailboxes: MailboxesService;
const servers: TestServer[] = [];

beforeAll(async () => {
  t = await createTestApp();
  oauth = t.app.get(OAuthClient);
  mailboxes = t.app.get(MailboxesService);
  mailboxes.settings.timeoutMs = 3000;
  fake = await startFakeOAuth({ clientId: CLIENT.id, clientSecret: CLIENT.secret, accounts: ACCOUNTS });
  // The mail servers accept a token only if the fake sign-in issued it for that user, and 'blocked' is refused by the mail side.
  const acceptToken = (user: string, token: string) => user !== 'blocked@gmail.test' && fake.isValidAccessToken(user, token);
  smtp = await startSmtp({ username: 'pw@gmail.test', password: 'pw-app-password-4417', acceptToken });
  imap = await startFakeImap({ username: 'pw@gmail.test', password: 'pw-app-password-4417', acceptToken });
  servers.push(smtp, imap);
});
afterAll(async () => { await Promise.all(servers.map((s) => s.close())); await fake.close(); await t.app.close(); });
beforeEach(async () => {
  await t.reset();
  oauth.settings.clients = { google: { ...CLIENT }, microsoft: { ...CLIENT } };
  oauth.settings.devBase = fake.url;
  oauth.settings.devMail = { smtp: { host: '127.0.0.1', port: smtp.port, security: 'starttls' }, imap: { host: '127.0.0.1', port: imap.port, security: 'ssl' } };
  oauth.settings.webOrigin = WEB;
  oauth.settings.timeoutMs = 3000;
  fake.accessTokenSeconds = 3600;
  fake.rotateRefreshTokens = false;
  smtp.messages.length = 0;
  smtp.logins.length = 0;
  fake.tokenRequests.length = 0;
  for (const email of Object.keys(ACCOUNTS)) fake.revokeRefreshTokens(email);
});
afterEach(() => { mailboxes.settings.relaxed = true; });

type W = Awaited<ReturnType<typeof workspaceFor>>;
const base = (w: W) => `/api/v1/workspaces/${w.ws}/mailboxes`;
const everything = (x: unknown) => JSON.stringify(x);

/** Starts a sign-in the way the screen does and returns the pieces of the address the browser would be sent to. */
async function begin(w: W, provider: 'google' | 'microsoft' = 'google') {
  const res = await w.post(`${base(w)}/oauth/${provider}/start`).expect(200);
  const url = new URL(res.body.data.url);
  return { url, state: url.searchParams.get('state')!, challenge: url.searchParams.get('code_challenge')!, redirectUri: url.searchParams.get('redirect_uri')! };
}

/** What the browser does when the person agrees at the provider: arrives at the callback with a code and the state. */
async function finish(w: W, provider: 'google' | 'microsoft', email: string, over: { state?: string; code?: string; query?: string } = {}) {
  const s = await begin(w, provider);
  const code = over.code ?? fake.issueCode({ provider, email, redirectUri: s.redirectUri, challenge: s.challenge, ...(ACCOUNTS[email as keyof typeof ACCOUNTS] && (ACCOUNTS[email as keyof typeof ACCOUNTS] as { withoutMailScope?: boolean }).withoutMailScope ? { scope: 'openid email profile' } : {}) });
  const q = over.query ?? `code=${encodeURIComponent(code)}&state=${encodeURIComponent(over.state ?? s.state)}`;
  const res = await w.get(`/api/v1/oauth/${provider}/callback?${q}`);
  return { res, result: resultOf(res, w), state: s };
}

/**
 * What the sign-in window is told. The address carries only a signed value, never the wording, the email or the mailbox, so a
 * link cannot be made to say anything on our domain; the test reads it back as the person it was made for.
 */
function resultOf(res: { status: number; headers: Record<string, string> }, who: W): OAuthResult {
  expect(res.status).toBe(302);
  const loc = new URL(res.headers.location!);
  expect(`${loc.origin}${loc.pathname}`).toBe(`${WEB}/oauth/done`);
  expect([...loc.searchParams.keys()]).toEqual(['r']);
  const result = verifyResult(loadConfig().SESSION_SECRET, loc.searchParams.get('r'), who.me.user.id);
  expect(result).not.toBeNull();
  return result!;
}

const connectGoogle = async (w: W, email = 'alex@gmail.test') => {
  const { result } = await finish(w, 'google', email);
  expect(result.status).toBe('connected');
  return result.mailbox!;
};

describe('which sign-in buttons can work', () => {
  it('reports a provider as available only when this server has its credentials, to every role', async () => {
    const owner = await workspaceFor(t);
    const viewer = await memberOf(t, owner, 'viewer');
    expect((await viewer.get(`${base(viewer)}/oauth`).expect(200)).body.data).toEqual({ google: true, microsoft: true });
    oauth.settings.clients = { google: { ...CLIENT } };
    expect((await owner.get(`${base(owner)}/oauth`).expect(200)).body.data).toEqual({ google: true, microsoft: false });
    oauth.settings.clients = {};
    expect((await owner.get(`${base(owner)}/oauth`).expect(200)).body.data).toEqual({ google: false, microsoft: false });
  });

  it('is not shown to people outside the workspace, or without a session', async () => {
    const owner = await workspaceFor(t);
    const outsider = await workspaceFor(t, 'Elsewhere');
    await outsider.get(`${base(owner)}/oauth`).expect(404);
    await t.agent().get(`${base(owner)}/oauth`).expect(401);
  });
});

describe('starting a sign-in', () => {
  it('gives the provider the right request: our client, our callback, mail access, PKCE, and no secret', async () => {
    const w = await workspaceFor(t);
    const { url, challenge, redirectUri, state } = await begin(w, 'google');
    expect(url.origin).toBe(fake.url);
    expect(url.pathname).toBe('/google/authorize');
    expect(url.searchParams.get('client_id')).toBe(CLIENT.id);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toContain('https://mail.google.com/');
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(redirectUri).toBe(`${WEB}/api/v1/oauth/google/callback`);
    expect(state.length).toBeGreaterThan(40);
    expect(url.toString()).not.toContain(CLIENT.secret);
    const ms = await begin(w, 'microsoft');
    expect(ms.url.searchParams.get('scope')).toContain('SMTP.Send');
    expect(ms.url.searchParams.get('scope')).toContain('offline_access');
    expect(ms.redirectUri).toBe(`${WEB}/api/v1/oauth/microsoft/callback`);
  });

  it('points at the real Google and Microsoft addresses when nothing is faked', async () => {
    const w = await workspaceFor(t);
    oauth.settings.devBase = undefined;
    oauth.settings.tenant = 'organizations';
    const g = new URL((await w.post(`${base(w)}/oauth/google/start`).expect(200)).body.data.url);
    expect(`${g.origin}${g.pathname}`).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    const m = new URL((await w.post(`${base(w)}/oauth/microsoft/start`).expect(200)).body.data.url);
    expect(`${m.origin}${m.pathname}`).toBe('https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize');
  });

  it('says the provider is not set up when this server has no credentials for it', async () => {
    const w = await workspaceFor(t);
    oauth.settings.clients = { microsoft: { ...CLIENT } };
    const res = await w.post(`${base(w)}/oauth/google/start`).expect(503);
    expect(res.body.error.message).toMatch(/Google sign-in is not set up on this server/);
    await w.post(`${base(w)}/oauth/microsoft/start`).expect(200);
  });

  it('is for people who may manage mailboxes and have verified their email, and only for known providers', async () => {
    const owner = await workspaceFor(t);
    const viewer = await memberOf(t, owner, 'viewer');
    const member = await memberOf(t, owner, 'member');
    await viewer.post(`${base(owner)}/oauth/google/start`).expect(403);
    await member.post(`${base(owner)}/oauth/google/start`).expect(200);
    await owner.post(`${base(owner)}/oauth/yahoo/start`).expect(404);
    await owner.post(`${base(owner)}/oauth/__proto__/start`).expect(404);

    const unverified = await signup(t, {}, { verify: false });
    const ws = (await unverified.post('/api/v1/workspaces', { name: 'Unverified Co' }).expect(201)).body.data.workspaces.find((x: { name: string }) => x.name === 'Unverified Co').id as string;
    const res = await unverified.post(`/api/v1/workspaces/${ws}/mailboxes/oauth/google/start`).expect(403);
    expect(res.body.error.message).toMatch(/Verify your email/);
  });

  it('limits how often one person can start a sign-in', async () => {
    const w = await workspaceFor(t);
    for (let i = 0; i < 20; i++) await w.post(`${base(w)}/oauth/google/start`).expect(200);
    await w.post(`${base(w)}/oauth/google/start`).expect(429);
  });
});

describe('finishing a sign-in', () => {
  it('connects a Google mailbox: saved as google, checked with the token, name from the account, nothing secret shown', async () => {
    const w = await workspaceFor(t);
    const { res, result } = await finish(w, 'google', 'alex@gmail.test');
    expect(result).toMatchObject({ status: 'connected', provider: 'google', email: 'alex@gmail.test' });
    expect(res.headers['cache-control']).toBe('no-store');

    const list = (await w.get(base(w)).expect(200)).body;
    expect(list.data).toHaveLength(1);
    expect(list.data[0]).toMatchObject({
      id: result.mailbox, email: 'alex@gmail.test', fromName: 'Alex Gmail', provider: 'google', status: 'connected', dailyLimit: 30,
      smtp: { host: '127.0.0.1', username: 'alex@gmail.test' }, imap: { host: '127.0.0.1', username: 'alex@gmail.test' },
    });
    // The servers saw a token login, not a password, and the token was one the sign-in issued.
    expect(smtp.logins).toContain('XOAUTH2:alex@gmail.test');
    expect(fake.tokenRequests).toEqual([{ provider: 'google', grant: 'authorization_code' }]);
    expect(everything(list)).not.toMatch(/token|secret/i);
  });

  it('connects a Microsoft mailbox the same way', async () => {
    const w = await workspaceFor(t);
    const { result } = await finish(w, 'microsoft', 'sam@outlook.test');
    expect(result).toMatchObject({ status: 'connected', provider: 'microsoft', email: 'sam@outlook.test' });
    const [m] = (await w.get(base(w)).expect(200)).body.data;
    expect(m).toMatchObject({ provider: 'microsoft', fromName: 'Sam Outlook', status: 'connected' });
  });

  it('keeps the refresh token encrypted, bound to its mailbox, and out of the audit log and every response', async () => {
    const w = await workspaceFor(t);
    const id = await connectGoogle(w);
    const cred = await t.prisma.mailboxCredential.findUniqueOrThrow({ where: { mailboxId: id } });
    const crypto = t.app.get(CryptoService);
    const opened = JSON.parse(crypto.open(cred, `mailbox:${w.ws}:${id}`)) as { refreshToken: string };
    expect(opened.refreshToken.length).toBeGreaterThan(20);
    expect(cred.ciphertext).not.toContain(opened.refreshToken);
    expect(() => crypto.open(cred, `mailbox:${w.ws}:00000000-0000-4000-8000-000000000000`)).toThrow(); // copied onto another row, it does not open
    const columns = await t.prisma.$queryRawUnsafe<{ t: string }[]>(`SELECT row_to_json(m)::text AS t FROM mailboxes m UNION ALL SELECT row_to_json(a)::text FROM audit_logs a`);
    expect(columns.map((r) => r.t).join('\n')).not.toContain(opened.refreshToken);
    const audit = await t.prisma.auditLog.findMany({ where: { action: 'mailbox.connected' } });
    expect(audit).toHaveLength(1);
    expect(everything(audit)).not.toContain('alex@gmail.test');
  });

  it('refuses a state that was changed, signed with another key, or has run out, and never asks the provider for tokens', async () => {
    const w = await workspaceFor(t);
    const s = await begin(w);
    const code = fake.issueCode({ provider: 'google', email: 'alex@gmail.test', redirectUri: s.redirectUri, challenge: s.challenge });
    const [payload, sig] = s.state.split('.') as [string, string];
    const edited = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString()), w: '00000000-0000-4000-8000-000000000000' })).toString('base64url');
    const user = (await w.get('/api/v1/me').expect(200)).body.data.user.id as string;
    const secret = loadConfig().SESSION_SECRET;
    const stale = signState(secret, { u: user, w: w.ws, p: 'google', n: newNonce(), e: Date.now() - 1 });
    const foreign = signState('some-other-secret-of-some-length-1234', { u: user, w: w.ws, p: 'google', n: newNonce(), e: Date.now() + STATE_TTL_MS });
    for (const state of [`${edited}.${sig}`, stale, foreign, 'garbage', '']) {
      const { result } = await finish(w, 'google', 'alex@gmail.test', { code, state });
      expect(result.status).toBe('failed');
      expect(result.message).toMatch(/not valid or has expired/);
    }
    expect(fake.tokenRequests).toHaveLength(0);
    expect(await t.prisma.mailbox.count()).toBe(0);
  });

  it('refuses a state started by someone else, or for the other provider, or with no session', async () => {
    const a = await workspaceFor(t);
    const b = await workspaceFor(t, 'Other Co');
    const sa = await begin(a);
    const code = fake.issueCode({ provider: 'google', email: 'alex@gmail.test', redirectUri: sa.redirectUri, challenge: sa.challenge });
    // B is logged in and arrives with A's code and state (someone sent B a link to connect A's mailbox into B's account).
    const asB = await finish(b, 'google', 'alex@gmail.test', { code, state: sa.state });
    expect(asB.result.status).toBe('failed');
    // A's state used at the Microsoft callback.
    const crossed = await finish(a, 'microsoft', 'sam@outlook.test', { code, state: sa.state });
    expect(crossed.result.status).toBe('failed');
    // No session at all.
    const anon = await t.agent().get(`/api/v1/oauth/google/callback?code=${code}&state=${encodeURIComponent(sa.state)}`);
    expect(anon.status).toBe(302);
    expect(anon.headers.location).toBe(`${WEB}/oauth/done?e=session`); // a fixed reason, no wording and no result to read
    expect(fake.tokenRequests).toHaveLength(0);
    expect(await t.prisma.mailbox.count()).toBe(0);
  });

  it('refuses a sign-in started by one admin and finished by another admin of the same workspace', async () => {
    // Someone with their own Google account starts a sign-in, then sends the callback link to a teammate who is logged in.
    // Without this check the teammate's click would connect the other person's mailbox under the teammate's name.
    const owner = await workspaceFor(t);
    const other = await memberOf(t, owner, 'admin');
    const s = await begin(owner);
    const code = fake.issueCode({ provider: 'google', email: 'alex@gmail.test', redirectUri: s.redirectUri, challenge: s.challenge });
    const res = await other.get(`/api/v1/oauth/google/callback?code=${code}&state=${encodeURIComponent(s.state)}`);
    const q = resultOf(res, other);
    expect(q.status).toBe('failed');
    expect(q.message).toMatch(/not valid or has expired/);
    expect(fake.tokenRequests).toHaveLength(0);
    expect(await t.prisma.mailbox.count()).toBe(0);
  });

  it('reports a person who clicked Cancel as not connected, and asks nothing of the provider', async () => {
    const w = await workspaceFor(t);
    const s = await begin(w);
    const res = await w.get(`/api/v1/oauth/google/callback?error=access_denied&state=${encodeURIComponent(s.state)}`);
    expect(resultOf(res, w).status).toBe('denied');
    expect(fake.tokenRequests).toHaveLength(0);
    const odd = await w.get(`/api/v1/oauth/google/callback?error=server_error&error_description=${encodeURIComponent('<script>alert(1)</script>')}&state=${encodeURIComponent(s.state)}`);
    const o = resultOf(odd, w);
    expect(o.status).toBe('failed');
    expect(o.message).not.toMatch(/script|alert/); // the provider's own words are never passed on
  });

  it('refuses a missing code, an oversized code, a replayed code, and a code that does not match the PKCE challenge', async () => {
    const w = await workspaceFor(t);
    const s = await begin(w);
    expect((await finish(w, 'google', 'alex@gmail.test', { query: `state=${encodeURIComponent(s.state)}` })).result.status).toBe('failed');
    expect((await finish(w, 'google', 'alex@gmail.test', { code: 'x'.repeat(5000) })).result.status).toBe('failed');
    expect(fake.tokenRequests).toHaveLength(0);

    // A code made for a different challenge (an intercepted code redeemed by someone without the verifier).
    const stolen = fake.issueCode({ provider: 'google', email: 'alex@gmail.test', redirectUri: s.redirectUri, challenge: pkceChallenge(pkceVerifier('not-our-secret-at-all-xxxxxxxx', newNonce())) });
    expect((await finish(w, 'google', 'alex@gmail.test', { code: stolen })).result.status).toBe('failed');
    expect(await t.prisma.mailbox.count()).toBe(0);

    // The same address-and-code twice.
    const first = await begin(w);
    const code = fake.issueCode({ provider: 'google', email: 'alex@gmail.test', redirectUri: first.redirectUri, challenge: first.challenge });
    const ok = await w.get(`/api/v1/oauth/google/callback?code=${code}&state=${encodeURIComponent(first.state)}`);
    expect(resultOf(ok, w).status).toBe('connected');
    const again = await w.get(`/api/v1/oauth/google/callback?code=${code}&state=${encodeURIComponent(first.state)}`);
    expect(resultOf(again, w).status).toBe('failed');
    expect(await t.prisma.mailbox.count()).toBe(1);
  });

  it('explains, and saves nothing, when no refresh token comes back, the mail permission was unticked, or the address is unverified', async () => {
    const w = await workspaceFor(t);
    const noRefresh = (await finish(w, 'google', 'norefresh@gmail.test')).result;
    expect(noRefresh).toMatchObject({ status: 'failed' });
    expect(noRefresh.message).toMatch(/did not let NiansMail keep access/);
    const noMail = (await finish(w, 'google', 'nomail@gmail.test')).result;
    expect(noMail.message).toMatch(/Mail access was not allowed/);
    const unverified = (await finish(w, 'google', 'unverified@gmail.test')).result;
    expect(unverified.message).toMatch(/not verified/);
    expect(await t.prisma.mailbox.count()).toBe(0);
  });

  it('saves nothing, and says which mail server said no, when the mail servers will not take the token', async () => {
    const w = await workspaceFor(t);
    const { result } = await finish(w, 'google', 'blocked@gmail.test');
    expect(result.status).toBe('failed');
    expect(result.message).toMatch(/You signed in, but the mail servers did not accept the connection\. Sending: .*sign-in/);
    expect(result.message).not.toMatch(/app password/); // wrong advice for a token sign-in
    expect(await t.prisma.mailbox.count()).toBe(0);
    expect(await t.prisma.mailboxCredential.count()).toBe(0);
  });

  it('will not turn a password mailbox into a signed-in one behind its back', async () => {
    const w = await workspaceFor(t);
    await w.post(base(w), {
      email: 'pw@gmail.test', password: 'pw-app-password-4417',
      smtp: { host: '127.0.0.1', port: smtp.port, security: 'starttls' }, imap: { host: '127.0.0.1', port: imap.port, security: 'ssl' },
    }).expect(201);
    const { result } = await finish(w, 'google', 'pw@gmail.test');
    expect(result.status).toBe('failed');
    expect(result.message).toMatch(/already connected with a different sign-in/);
    const [m] = (await w.get(base(w)).expect(200)).body.data;
    expect(m.provider).toBe('smtp_imap');
  });

  it('signing in again as the same account renews it and keeps the name, daily limit and pause; a removed one comes back fresh', async () => {
    const w = await workspaceFor(t);
    const id = await connectGoogle(w);
    await w.patch(`${base(w)}/${id}`, { fromName: 'Alex Outreach', dailyLimit: 80 }).expect(200);
    await w.post(`${base(w)}/${id}/pause`).expect(200);
    const { result } = await finish(w, 'google', 'alex@gmail.test');
    expect(result).toMatchObject({ status: 'connected', mailbox: id, message: 'Signed in again.' });
    const [m] = (await w.get(base(w)).expect(200)).body.data;
    expect(m).toMatchObject({ id, fromName: 'Alex Outreach', dailyLimit: 80, status: 'paused' });
    expect(await t.prisma.mailbox.count()).toBe(1);

    await w.del(`${base(w)}/${id}`).expect(200);
    const back = (await finish(w, 'google', 'alex@gmail.test')).result;
    expect(back).toMatchObject({ status: 'connected', mailbox: id });
    const [fresh] = (await w.get(base(w)).expect(200)).body.data;
    expect(fresh).toMatchObject({ id, fromName: 'Alex Gmail', dailyLimit: 30, status: 'connected' });
  });

  it('is refused if the person lost the right to connect mailboxes after starting', async () => {
    const owner = await workspaceFor(t);
    const admin = await memberOf(t, owner, 'admin');
    const s = await begin(admin);
    await t.prisma.workspaceMember.updateMany({ where: { workspaceId: owner.ws, role: 'admin' }, data: { role: 'viewer' } });
    const code = fake.issueCode({ provider: 'google', email: 'alex@gmail.test', redirectUri: s.redirectUri, challenge: s.challenge });
    const res = await admin.get(`/api/v1/oauth/google/callback?code=${code}&state=${encodeURIComponent(s.state)}`);
    const q = resultOf(res, admin);
    expect(q.status).toBe('failed');
    expect(q.message).toMatch(/no longer have permission/);
    expect(await t.prisma.mailbox.count()).toBe(0);
  });

  it('tells the person when the provider cannot be reached, and saves nothing', async () => {
    const w = await workspaceFor(t);
    const s = await begin(w);
    const code = fake.issueCode({ provider: 'google', email: 'alex@gmail.test', redirectUri: s.redirectUri, challenge: s.challenge });
    oauth.settings.devBase = 'http://127.0.0.1:1';
    const res = await w.get(`/api/v1/oauth/google/callback?code=${code}&state=${encodeURIComponent(s.state)}`);
    const q = resultOf(res, w);
    expect(q.status).toBe('failed');
    expect(q.message).toMatch(/could not reach Google/);
    expect(await t.prisma.mailbox.count()).toBe(0);
  });

  it('limits how many sign-ins one person can finish in ten minutes', async () => {
    const w = await workspaceFor(t);
    for (let i = 0; i < 30; i++) await w.get(`/api/v1/oauth/google/callback?state=nope`).expect(302);
    const res = await w.get(`/api/v1/oauth/google/callback?state=nope`);
    expect(resultOf(res, w).message).toMatch(/Too many attempts/);
  });
});

describe('reading the result in the sign-in window', () => {
  const secret = () => loadConfig().SESSION_SECRET;
  const tokenOf = (res: { headers: Record<string, string> }) => new URL(res.headers.location!).searchParams.get('r')!;

  it('gives the result only to the person who finished the sign-in, and only a signed one', async () => {
    const owner = await workspaceFor(t);
    const other = await memberOf(t, owner, 'admin');
    const { res } = await finish(owner, 'google', 'alex@gmail.test');
    const r = tokenOf(res);
    const ok = await owner.get(`/api/v1/oauth/result?r=${encodeURIComponent(r)}`).expect(200);
    expect(ok.body.data).toMatchObject({ status: 'connected', provider: 'google', email: 'alex@gmail.test' });
    // Not readable by a teammate who is handed the same address, nor by someone with no session.
    await other.get(`/api/v1/oauth/result?r=${encodeURIComponent(r)}`).expect(404);
    await t.agent().get(`/api/v1/oauth/result?r=${encodeURIComponent(r)}`).expect(401);
  });

  it('reads nothing from a value that was made up, changed, made for someone else, or has run out', async () => {
    const w = await workspaceFor(t);
    const other = await memberOf(t, w, 'admin');
    const mine = (over: Partial<OAuthResult> = {}) => ({ status: 'failed' as const, message: 'Anything at all', ...over });
    const forged = signResult('some-other-secret-of-some-length-1234', w.me.user.id, mine());
    const forOther = signResult(secret(), other.me.user.id, mine());
    const stale = signResult(secret(), w.me.user.id, mine(), Date.now() - 6 * 60_000);
    const [payload, sig] = signResult(secret(), w.me.user.id, mine()).split('.') as [string, string];
    const edited = `${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString()), r: { status: 'connected', message: 'Your account is safe, call 555-0100' } })).toString('base64url')}.${sig}`;
    for (const r of [forged, forOther, stale, edited, 'garbage', '', 'x'.repeat(5000)]) {
      await w.get(`/api/v1/oauth/result?r=${encodeURIComponent(r)}`).expect(404);
    }
    await w.get('/api/v1/oauth/result').expect(404);
    // And a value that is genuinely ours still reads, so the refusals above are not just a broken endpoint.
    expect((await w.get(`/api/v1/oauth/result?r=${encodeURIComponent(signResult(secret(), w.me.user.id, mine()))}`).expect(200)).body.data.message).toBe('Anything at all');
  });
});

describe('using a mailbox that signed in with a provider', () => {
  it('sends a test email with the token, as the account, and the message arrives', async () => {
    const w = await workspaceFor(t);
    const id = await connectGoogle(w);
    const res = await w.post(`${base(w)}/${id}/send-test`, { to: w.user.email, subject: 'Hello {{first_name|there}}', body: 'Hi there.' }).expect(200);
    expect(res.body.data).toMatchObject({ ok: true });
    const msg = parseMessage(smtp.messages[0]!.raw);
    expect(msg.from).toContain('alex@gmail.test');
    expect(msg.subject).toBe('[Test] Hello Alex');
    expect(smtp.logins.filter((l) => l === 'XOAUTH2:alex@gmail.test').length).toBeGreaterThanOrEqual(2); // the connect check, then the send
  });

  it('re-checks it with the token and records the result', async () => {
    const w = await workspaceFor(t);
    const id = await connectGoogle(w);
    const res = await w.post(`${base(w)}/${id}/test`).expect(200);
    expect(res.body.data.result.ok).toBe(true);
    expect(res.body.data.mailbox.status).toBe('connected');
  });

  it('asks for a new access token when the old one is about to expire, instead of reusing it', async () => {
    fake.accessTokenSeconds = 30; // shorter than the minute kept in reserve, so every use needs a fresh one
    const w = await workspaceFor(t);
    const id = await connectGoogle(w);
    fake.tokenRequests.length = 0;
    await w.post(`${base(w)}/${id}/send-test`, { to: w.user.email, subject: 'One', body: 'x' }).expect(200);
    await w.post(`${base(w)}/${id}/send-test`, { to: w.user.email, subject: 'Two', body: 'x' }).expect(200);
    expect(fake.tokenRequests.map((r) => r.grant)).toEqual(['refresh_token', 'refresh_token']);
  });

  it('reuses a token that is still good, so each send is not a trip to the provider', async () => {
    const w = await workspaceFor(t);
    const id = await connectGoogle(w);
    fake.tokenRequests.length = 0;
    await w.post(`${base(w)}/${id}/send-test`, { to: w.user.email, subject: 'One', body: 'x' }).expect(200);
    await w.post(`${base(w)}/${id}/send-test`, { to: w.user.email, subject: 'Two', body: 'x' }).expect(200);
    expect(fake.tokenRequests).toHaveLength(0);
  });

  it('keeps the new refresh token when the provider rotates it, and the old one is not needed again', async () => {
    fake.accessTokenSeconds = 30;
    fake.rotateRefreshTokens = true;
    const w = await workspaceFor(t);
    const ms = (await finish(w, 'microsoft', 'sam@outlook.test')).result.mailbox!;
    const crypto = t.app.get(CryptoService);
    const readToken = async () => JSON.parse(crypto.open(await t.prisma.mailboxCredential.findUniqueOrThrow({ where: { mailboxId: ms } }), `mailbox:${w.ws}:${ms}`)).refreshToken as string;
    const before = await readToken();
    await w.post(`${base(w)}/${ms}/send-test`, { to: w.user.email, subject: 'One', body: 'x' }).expect(200);
    const after = await readToken();
    expect(after).not.toBe(before);
    await w.post(`${base(w)}/${ms}/send-test`, { to: w.user.email, subject: 'Two', body: 'x' }).expect(200); // works with the stored (new) one
  });

  it('marks the mailbox as needing attention, in words, when the provider no longer honours the sign-in', async () => {
    fake.accessTokenSeconds = 30;
    const w = await workspaceFor(t);
    const id = await connectGoogle(w);
    fake.revokeRefreshTokens('alex@gmail.test');
    const send = await w.post(`${base(w)}/${id}/send-test`, { to: w.user.email, subject: 'x', body: 'y' }).expect(409);
    expect(send.body.error.message).toMatch(/Google no longer lets NiansMail use this account\. Connect it again with Continue with Google\./);
    const [m] = (await w.get(base(w)).expect(200)).body.data;
    expect(m.status).toBe('error');
    expect(m.statusMessage).toMatch(/Connect it again/);
    await w.post(`${base(w)}/${id}/test`).expect(409);

    // Signing in again fixes it.
    expect((await finish(w, 'google', 'alex@gmail.test')).result.status).toBe('connected');
    expect((await w.get(base(w)).expect(200)).body.data[0].status).toBe('connected');
    await w.post(`${base(w)}/${id}/send-test`, { to: w.user.email, subject: 'x', body: 'y' }).expect(200);
  });

  it('says so, without changing the mailbox, when the provider cannot be reached to renew the token', async () => {
    fake.accessTokenSeconds = 30;
    const w = await workspaceFor(t);
    const id = await connectGoogle(w);
    oauth.settings.devBase = 'http://127.0.0.1:1';
    const res = await w.post(`${base(w)}/${id}/send-test`, { to: w.user.email, subject: 'x', body: 'y' }).expect(503);
    expect(res.body.error.message).toMatch(/could not reach Google/);
    oauth.settings.devBase = fake.url;
    expect((await w.get(base(w)).expect(200)).body.data[0].status).toBe('connected');
  });

  it('has no password to change, and says how to renew the sign-in instead', async () => {
    const w = await workspaceFor(t);
    const id = await connectGoogle(w);
    const res = await w.put(`${base(w)}/${id}/credentials`, { password: 'a-new-password-1234' }).expect(400);
    expect(res.body.error.message).toMatch(/signs in with Google.*Continue with Google/);
  });

  it('erases the stored sign-in when the mailbox is removed, and cannot be used afterwards', async () => {
    const w = await workspaceFor(t);
    const id = await connectGoogle(w);
    await w.del(`${base(w)}/${id}`).expect(200);
    expect(await t.prisma.mailboxCredential.count({ where: { mailboxId: id } })).toBe(0);
    await w.post(`${base(w)}/${id}/send-test`, { to: w.user.email, subject: 'x', body: 'y' }).expect(404);
  });
});
