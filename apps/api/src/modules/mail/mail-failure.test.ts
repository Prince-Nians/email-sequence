import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, newUser, ORIGIN, signup, workspaceFor, type TestApp } from '../../test/harness';
import { mailErrorSummary } from './mailer';

let t: TestApp;
beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.app.close(); });
beforeEach(async () => { await t.reset(); });

/** Runs `fn` while every email send fails the way an unreachable or misconfigured SMTP server does. */
async function whileMailIsDown<T>(fn: () => Promise<T>): Promise<T> {
  const original = t.mailer.send.bind(t.mailer);
  t.mailer.send = async () => { throw Object.assign(new Error('getaddrinfo ENOTFOUND smtp.invalid'), { code: 'EDNS', command: 'CONN' }); };
  try { return await fn(); } finally { t.mailer.send = original; }
}

describe('when the mail server is down (finding: sign-up returned 500 and left a half-created account)', () => {
  it('still creates the account and logs the user in; resend then reports a clear 503 and works once mail is back', async () => {
    const u = newUser();
    const agent = t.agent();
    const res = await whileMailIsDown(() => agent.post('/api/v1/auth/register').set('Origin', ORIGIN).send(u).expect(201));
    expect(res.body.data.user).toMatchObject({ email: u.email, emailVerified: false });
    expect(await t.prisma.user.count({ where: { email: u.email } })).toBe(1);
    // The session works, so the person is in the app with a "verify your email" banner.
    await agent.get('/api/v1/me').expect(200);

    // Resend is an explicit request, so it says plainly that it could not send.
    const csrf = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('nm_csrf='))!.split(';')[0]!.slice('nm_csrf='.length);
    const resend = () => agent.post('/api/v1/auth/resend-verification').set('Origin', ORIGIN).set('X-CSRF-Token', decodeURIComponent(csrf)).send({});
    const failed = await whileMailIsDown(() => resend().expect(503));
    expect(failed.body.error).toMatchObject({ code: 'UNAVAILABLE', message: expect.stringContaining('could not send the email') });
    await resend().expect(200);
    expect(t.mailer.outbox.some((m) => m.to === u.email && m.subject.includes('Verify'))).toBe(true);
  });

  it('does not leave a pending invitation behind when the invitation email cannot be sent', async () => {
    const owner = await workspaceFor(t);
    const invited = newUser().email;
    const failed = await whileMailIsDown(() => owner.post(`/api/v1/workspaces/${owner.ws}/invitations`, { email: invited, role: 'member' }).expect(503));
    expect(failed.body.error).toMatchObject({ code: 'UNAVAILABLE', message: expect.stringContaining('no invitation was created') });
    expect((await owner.get(`/api/v1/workspaces/${owner.ws}/invitations`).expect(200)).body.data).toEqual([]);

    await owner.post(`/api/v1/workspaces/${owner.ws}/invitations`, { email: invited, role: 'member' }).expect(201);
    expect((await owner.get(`/api/v1/workspaces/${owner.ws}/invitations`).expect(200)).body.data).toHaveLength(1);
  });

  it('a verified owner is unaffected: forgot-password still answers 200 without waiting on mail', async () => {
    const u = await signup(t);
    await whileMailIsDown(() => t.agent().post('/api/v1/auth/forgot-password').set('Origin', ORIGIN).send({ email: u.user.email }).expect(200));
  });
});

describe('mailErrorSummary', () => {
  it('keeps what is needed to diagnose and removes recipient addresses', () => {
    const s = mailErrorSummary(Object.assign(new Error('550 5.1.1 <jane.doe@example.com>: Recipient address rejected for jane.doe@example.com'), { code: 'EENVELOPE', command: 'RCPT TO', responseCode: 550 }));
    expect(s).toMatchObject({ code: 'EENVELOPE', command: 'RCPT TO', responseCode: 550 });
    expect(s.reason).not.toContain('jane.doe');
    expect(s.reason).toContain('[address]');
    expect(mailErrorSummary(undefined).reason).toBe('unknown error');
  });
});
