import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestApp, newUser, ORIGIN, signup, tokenFromMail, type TestApp } from '../test/harness';

let t: TestApp;
beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.app.close(); });
beforeEach(async () => { await t.reset(); });

const SECRET = 'test-proxy-secret-0123456789';
const fromIp = (req: import('supertest').Test, ip: string) => req.set('x-nm-proxy-secret', SECRET).set('x-nm-client-ip', ip);

describe('client IP and rate limiting (finding: spoofable X-Forwarded-For)', () => {
  it('ignores X-Forwarded-For, so rotating it does not escape the limiter', async () => {
    const u = newUser();
    await t.agent().post('/api/v1/auth/register').set('Origin', ORIGIN).send(u).expect(201);
    for (let i = 0; i < 10; i++) {
      await t.agent().post('/api/v1/auth/login').set('Origin', ORIGIN).set('X-Forwarded-For', `10.0.0.${i}`).send({ email: u.email, password: 'nope nope nope' }).expect(401);
    }
    await t.agent().post('/api/v1/auth/login').set('Origin', ORIGIN).set('X-Forwarded-For', '203.0.113.99').send({ email: u.email, password: u.password }).expect(429);
  });

  it('ignores x-nm-client-ip without the correct secret', async () => {
    const u = newUser();
    await t.agent().post('/api/v1/auth/register').set('Origin', ORIGIN).send(u).expect(201);
    for (let i = 0; i < 10; i++) {
      await t.agent().post('/api/v1/auth/login').set('Origin', ORIGIN).set('x-nm-proxy-secret', 'wrong-secret-wrong-secret').set('x-nm-client-ip', `198.51.100.${i}`).send({ email: u.email, password: 'nope nope nope' }).expect(401);
    }
    await t.agent().post('/api/v1/auth/login').set('Origin', ORIGIN).set('x-nm-proxy-secret', 'wrong-secret-wrong-secret').set('x-nm-client-ip', '198.51.100.200').send({ email: u.email, password: u.password }).expect(429);
  });

  it('keeps separate buckets per real client when the proxy proves the address', async () => {
    const u = newUser();
    await t.agent().post('/api/v1/auth/register').set('Origin', ORIGIN).send(u).expect(201);
    for (let i = 0; i < 10; i++) await fromIp(t.agent().post('/api/v1/auth/login').set('Origin', ORIGIN), '192.0.2.1').send({ email: u.email, password: 'nope nope nope' }).expect(401);
    await fromIp(t.agent().post('/api/v1/auth/login').set('Origin', ORIGIN), '192.0.2.1').send({ email: u.email, password: u.password }).expect(429);
    // A different, legitimately identified client is unaffected by the first one's failures.
    await fromIp(t.agent().post('/api/v1/auth/login').set('Origin', ORIGIN), '192.0.2.2').send({ email: u.email, password: u.password }).expect(200);
  });

  it('caps guessing against one account even from many addresses (per-email limit)', async () => {
    const u = newUser();
    await t.agent().post('/api/v1/auth/register').set('Origin', ORIGIN).send(u).expect(201);
    for (let i = 0; i < 40; i++) await fromIp(t.agent().post('/api/v1/auth/login').set('Origin', ORIGIN), `192.0.2.${i + 10}`).send({ email: u.email, password: 'nope nope nope' }).expect(401);
    await fromIp(t.agent().post('/api/v1/auth/login').set('Origin', ORIGIN), '192.0.2.250').send({ email: u.email, password: u.password }).expect(429);
  });
});

describe('rate limiter pruning (finding: wrong window)', () => {
  afterEach(() => vi.useRealTimers());
  it('does not evict a longer-lived key when pruning with a shorter window', async () => {
    vi.useFakeTimers();
    const { limiter } = t;
    limiter.reset();
    for (let i = 0; i < 3; i++) limiter.check('hourly', 3, 3_600_000);
    vi.advanceTimersByTime(20 * 60_000);
    for (let i = 0; i <= 10_001; i++) limiter.check(`short:${i}`, 5, 15 * 60_000); // forces a prune pass
    expect(() => limiter.check('hourly', 3, 3_600_000)).toThrow(/Too many attempts/);
  });
});

describe('single-use tokens are atomic (finding: concurrent reuse)', () => {
  it('lets only one of two simultaneous password resets succeed', async () => {
    const u = await signup(t);
    await t.agent().post('/api/v1/auth/forgot-password').set('Origin', ORIGIN).send({ email: u.user.email }).expect(200);
    const token = tokenFromMail(t.mailer.outbox.find((m) => m.subject.includes('Reset'))!.text);
    const reset = (pw: string) => t.agent().post('/api/v1/auth/reset-password').set('Origin', ORIGIN).send({ token, password: pw });
    const results = await Promise.all([reset('first new passphrase 11'), reset('second new passphrase 22')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
  });
  it('lets only one of two simultaneous email verifications succeed', async () => {
    const u = await signup(t, {}, { verify: false });
    const token = tokenFromMail(t.mailer.outbox.find((m) => m.to === u.user.email && m.subject.includes('Verify'))!.text);
    const verify = () => t.agent().post('/api/v1/auth/verify-email').set('Origin', ORIGIN).send({ token });
    const results = await Promise.all([verify(), verify()]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
  });
});

describe('last owner cannot be lost to a race (finding: owner count race)', () => {
  it('keeps at least one owner when two owners demote each other at once', async () => {
    for (let round = 0; round < 5; round++) {
      await t.reset();
      const a = await signup(t);
      const ws = (await a.post('/api/v1/workspaces', { name: 'Race Team' }).expect(201)).body.data.workspaces[0].id as string;
      const b = await signup(t);
      await a.post(`/api/v1/workspaces/${ws}/invitations`, { email: b.user.email, role: 'admin' }).expect(201);
      const token = tokenFromMail(t.mailer.outbox.find((m) => m.to === b.user.email && m.subject.includes('invited'))!.text);
      await b.post('/api/v1/invitations/accept', { token }).expect(200);
      await a.patch(`/api/v1/workspaces/${ws}/members/${b.me.user.id}`, { role: 'owner' }).expect(200);

      const [r1, r2] = await Promise.all([
        a.patch(`/api/v1/workspaces/${ws}/members/${b.me.user.id}`, { role: 'member' }),
        b.patch(`/api/v1/workspaces/${ws}/members/${a.me.user.id}`, { role: 'member' }),
      ]);
      expect([r1.status, r2.status].filter((s) => s === 200).length).toBeLessThanOrEqual(1);
      expect(await t.prisma.workspaceMember.count({ where: { workspaceId: ws, role: 'owner' } })).toBeGreaterThanOrEqual(1);
    }
  });
  it('keeps one owner when an owner leaves while removing the other owner', async () => {
    const a = await signup(t);
    const ws = (await a.post('/api/v1/workspaces', { name: 'Leave Race' }).expect(201)).body.data.workspaces[0].id as string;
    const b = await signup(t);
    await a.post(`/api/v1/workspaces/${ws}/invitations`, { email: b.user.email, role: 'admin' }).expect(201);
    await b.post('/api/v1/invitations/accept', { token: tokenFromMail(t.mailer.outbox.find((m) => m.to === b.user.email && m.subject.includes('invited'))!.text) }).expect(200);
    await a.patch(`/api/v1/workspaces/${ws}/members/${b.me.user.id}`, { role: 'owner' }).expect(200);
    await Promise.all([a.del(`/api/v1/workspaces/${ws}/members/${a.me.user.id}`), a.del(`/api/v1/workspaces/${ws}/members/${b.me.user.id}`)]);
    expect(await t.prisma.workspaceMember.count({ where: { workspaceId: ws, role: 'owner' } })).toBeGreaterThanOrEqual(1);
  });
});

describe('invitation abuse (finding: unverified phishing and header injection)', () => {
  it('requires a verified email before inviting', async () => {
    const owner = await signup(t, {}, { verify: false });
    const ws = (await owner.post('/api/v1/workspaces', { name: 'Unverified Co' }).expect(201)).body.data.workspaces[0].id as string;
    const res = await owner.post(`/api/v1/workspaces/${ws}/invitations`, { email: 'x@example.com', role: 'member' }).expect(403);
    expect(res.body.error.message).toMatch(/Verify your email/);
    expect(t.mailer.outbox.find((m) => m.to === 'x@example.com')).toBeUndefined();
  });
  it('rejects line breaks in names, so they cannot reach email subjects', async () => {
    await t.agent().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ ...newUser(), name: 'Eve\r\nBcc: victim@example.com' }).expect(400);
    const u = await signup(t);
    await u.post('/api/v1/workspaces', { name: 'Team\nSubject: forged' }).expect(400);
  });
});

describe('sessions (finding: documented idle expiry was not enforced)', () => {
  it('expires a session that has been idle too long', async () => {
    const u = await signup(t);
    await u.get('/api/v1/me').expect(200);
    await t.prisma.session.updateMany({ data: { lastSeenAt: new Date(Date.now() - 15 * 86_400_000) } });
    await u.get('/api/v1/me').expect(401);
  });
});

describe('invitation preview (finding: shared rate limit could lock everyone out)', () => {
  it('is not throttled by other visitors', async () => {
    for (let i = 0; i < 40; i++) await t.agent().get('/api/v1/invitations/preview?token=not-a-real-token-xxxxxxxxxxxx').expect(400);
    // A genuine invitation still previews afterwards.
    const owner = await signup(t);
    const ws = (await owner.post('/api/v1/workspaces', { name: 'Preview Co' }).expect(201)).body.data.workspaces[0].id as string;
    await owner.post(`/api/v1/workspaces/${ws}/invitations`, { email: 'p@example.com', role: 'viewer' }).expect(201);
    const token = tokenFromMail(t.mailer.outbox.find((m) => m.to === 'p@example.com')!.text);
    await t.agent().get(`/api/v1/invitations/preview?token=${token}`).expect(200);
  });
});
