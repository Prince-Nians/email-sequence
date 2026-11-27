import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, csrfOf, newUser, ORIGIN, signup, tokenFromMail, type TestApp } from '../../test/harness';

let t: TestApp;
beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.app.close(); });
beforeEach(async () => { await t.reset(); });

describe('registration', () => {
  it('creates the account, hashes the password, and sets a hardened session cookie', async () => {
    const u = newUser();
    const res = await t.agent().post('/api/v1/auth/register').set('Origin', ORIGIN).send(u).expect(201);
    expect(res.body.data.user).toMatchObject({ email: u.email, name: u.name, emailVerified: false });
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|password/i);

    const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    const session = cookies.find((c) => c.startsWith('nm_session='))!;
    expect(session).toMatch(/HttpOnly/i);
    expect(session).toMatch(/SameSite=Lax/i);
    expect(cookies.find((c) => c.startsWith('nm_csrf='))).not.toMatch(/HttpOnly/i);

    const row = await t.prisma.user.findUniqueOrThrow({ where: { email: u.email } });
    expect(row.passwordHash).toMatch(/^\$argon2id\$/);
    expect(row.passwordHash).not.toContain(u.password);
    // Only a hash of the session token is stored.
    const raw = decodeURIComponent(session.split(';')[0]!.slice('nm_session='.length));
    expect(await t.prisma.session.count({ where: { tokenHash: raw } })).toBe(0);
    expect(await t.prisma.session.count()).toBe(1);
  });

  it('normalizes email case and rejects duplicates', async () => {
    const u = newUser({ email: 'Ada@Example.com' });
    await t.agent().post('/api/v1/auth/register').set('Origin', ORIGIN).send(u).expect(201);
    const dup = await t.agent().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ ...u, email: 'ADA@example.COM' }).expect(409);
    expect(dup.body.error.code).toBe('CONFLICT');
  });

  it('returns field-level validation errors', async () => {
    const res = await t.agent().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ name: '', email: 'nope', password: 'short' }).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.map((d: { path: string }) => d.path).sort()).toEqual(['email', 'name', 'password']);
  });

  it('sends a verification email and verifies once', async () => {
    const u = await signup(t, {}, { verify: false });
    const mail = t.mailer.outbox.find((m) => m.to === u.user.email)!;
    const token = tokenFromMail(mail.text);
    await t.agent().post('/api/v1/auth/verify-email').set('Origin', ORIGIN).send({ token }).expect(200);
    expect((await u.get('/api/v1/me').expect(200)).body.data.user.emailVerified).toBe(true);
    await t.agent().post('/api/v1/auth/verify-email').set('Origin', ORIGIN).send({ token }).expect(400);
  });
});

describe('login and sessions', () => {
  it('gives the same answer for a wrong password and an unknown email', async () => {
    const u = await signup(t);
    const wrong = await t.agent().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: u.user.email, password: 'wrong password 1' }).expect(401);
    const unknown = await t.agent().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: 'ghost@example.com', password: 'wrong password 1' }).expect(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
    expect(wrong.body.error.code).toBe(unknown.body.error.code);
  });

  it('logs in, reads /me, and is locked out of /me without a cookie', async () => {
    const u = await signup(t);
    const agent = t.agent();
    await agent.post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: u.user.email, password: u.user.password }).expect(200);
    expect((await agent.get('/api/v1/me').expect(200)).body.data.user.email).toBe(u.user.email);
    await t.agent().get('/api/v1/me').expect(401);
  });

  it('rejects state-changing requests without the CSRF token, then logout revokes the session', async () => {
    const u = await signup(t);
    const noToken = await u.agent.post('/api/v1/auth/logout').set('Origin', ORIGIN).send({}).expect(403);
    expect(noToken.body.error.code).toBe('FORBIDDEN');
    await u.agent.post('/api/v1/auth/logout').set('Origin', ORIGIN).set('X-CSRF-Token', 'wrong-token').send({}).expect(403);
    await u.post('/api/v1/auth/logout').expect(200);
    await u.get('/api/v1/me').expect(401);
  });

  it('refuses a replayed revoked session token', async () => {
    const u = await signup(t);
    const cookie = u.agent.jar.getCookies({ domain: '127.0.0.1', path: '/', secure: false, script: false } as never);
    expect(cookie.length).toBeGreaterThan(0);
    await u.post('/api/v1/auth/logout').expect(200);
    await t.agent().get('/api/v1/me').set('Cookie', cookie.map((c) => c.toString()).join('; ')).expect(401);
  });

  it('blocks requests from other origins', async () => {
    const res = await t.agent().post('/api/v1/auth/login').set('Origin', 'https://evil.example').send({ email: 'a@b.co', password: 'x' }).expect(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('rate-limits repeated failed logins', async () => {
    const u = await signup(t);
    for (let i = 0; i < 10; i++) await t.agent().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: u.user.email, password: 'nope nope nope' }).expect(401);
    const res = await t.agent().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: u.user.email, password: u.user.password }).expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
  });
});

describe('password reset', () => {
  it('answers identically for unknown emails and sends nothing', async () => {
    const res = await t.agent().post('/api/v1/auth/forgot-password').set('Origin', ORIGIN).send({ email: 'ghost@example.com' }).expect(200);
    expect(res.body).toEqual({ data: { ok: true } });
    expect(t.mailer.outbox).toHaveLength(0);
  });

  it('resets once, signs everyone out, and the old password stops working', async () => {
    const u = await signup(t);
    await t.agent().post('/api/v1/auth/forgot-password').set('Origin', ORIGIN).send({ email: u.user.email }).expect(200);
    const mail = t.mailer.outbox.find((m) => m.subject.includes('Reset'))!;
    const token = tokenFromMail(mail.text);
    const newPassword = 'a brand new passphrase 7';
    await t.agent().post('/api/v1/auth/reset-password').set('Origin', ORIGIN).send({ token, password: newPassword }).expect(200);
    await t.agent().post('/api/v1/auth/reset-password').set('Origin', ORIGIN).send({ token, password: 'another passphrase 8' }).expect(400);
    await u.get('/api/v1/me').expect(401);
    await t.agent().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: u.user.email, password: u.user.password }).expect(401);
    const login = await t.agent().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: u.user.email, password: newPassword }).expect(200);
    expect(csrfOf(login)).toBeTruthy();
  });
});

describe('audit', () => {
  it('records register, failed login and login without storing passwords', async () => {
    const u = await signup(t, {}, { verify: false });
    await t.agent().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: u.user.email, password: 'nope nope nope' }).expect(401);
    const logs = await t.prisma.auditLog.findMany({ orderBy: { createdAt: 'asc' } });
    expect(logs.map((l) => l.action)).toEqual(['auth.register', 'auth.login_failed']);
    expect(JSON.stringify(logs)).not.toContain(u.user.password);
  });
});
