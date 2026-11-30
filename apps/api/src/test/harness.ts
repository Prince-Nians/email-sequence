import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { Response } from 'supertest';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? 'postgresql://prince@localhost:5432/niansmail_test';
process.env.ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
process.env.SESSION_SECRET ??= 'x'.repeat(32);
process.env.WEB_ORIGIN = 'http://localhost:3100';
process.env.PROXY_SECRET = 'test-proxy-secret-0123456789';
// Mailbox tests connect to local test mail servers on loopback, which the production rules forbid.
process.env.MAIL_DEV_RELAXED = '1';

export const ORIGIN = 'http://localhost:3100';

export async function createTestApp() {
  const { AppModule } = await import('../app.module');
  const { configureApp } = await import('../bootstrap');
  const { PrismaService } = await import('../common/prisma.service');
  const { RateLimiter } = await import('../common/rate-limiter');
  const { DevMailer } = await import('../modules/mail/mailer');
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app: INestApplication = mod.createNestApplication();
  configureApp(app);
  await app.init();
  const prisma = app.get(PrismaService);
  const limiter = app.get(RateLimiter);
  const mailer = app.get(DevMailer);
  if (!/_test(\?|$)/.test(process.env.DATABASE_URL!)) throw new Error('Refusing to run tests against a non-test database');
  return {
    app, prisma, limiter, mailer,
    server: () => app.getHttpServer(),
    agent: () => request.agent(app.getHttpServer()),
    reset: async () => {
      await prisma.$executeRawUnsafe('TRUNCATE users, workspaces, audit_logs RESTART IDENTITY CASCADE');
      limiter.reset();
      mailer.outbox.length = 0;
    },
  };
}
export type TestApp = Awaited<ReturnType<typeof createTestApp>>;

export const csrfOf = (res: Response): string => {
  const raw = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('nm_csrf='));
  if (!raw) throw new Error('no csrf cookie in response');
  return decodeURIComponent(raw.split(';')[0]!.slice('nm_csrf='.length));
};

export const tokenFromMail = (text: string): string => /token=([A-Za-z0-9_-]+)/.exec(text)![1]!;

let n = 0;
export const newUser = (over: Partial<{ name: string; email: string; password: string }> = {}) => ({
  name: 'Test User', email: `user${++n}-${Date.now()}@example.com`, password: 'correct horse battery 9', ...over,
});

/** Registers through the real endpoint and returns an agent that carries the session and the CSRF token. */
export async function signup(t: TestApp, over: Parameters<typeof newUser>[0] = {}, opts: { verify?: boolean } = {}) {
  const agent = t.agent();
  const user = newUser(over);
  const res = await agent.post('/api/v1/auth/register').set('Origin', ORIGIN).send(user).expect(201);
  const csrf = csrfOf(res);
  if (opts.verify !== false) {
    const mail = t.mailer.outbox.find((m) => m.to === user.email && m.subject.includes('Verify'))!;
    await t.agent().post('/api/v1/auth/verify-email').set('Origin', ORIGIN).send({ token: tokenFromMail(mail.text) }).expect(200);
  }
  const post = (url: string, body?: object) => agent.post(url).set('Origin', ORIGIN).set('X-CSRF-Token', csrf).send(body ?? {});
  const patch = (url: string, body: object) => agent.patch(url).set('Origin', ORIGIN).set('X-CSRF-Token', csrf).send(body);
  const put = (url: string, body: object) => agent.put(url).set('Origin', ORIGIN).set('X-CSRF-Token', csrf).send(body);
  const del = (url: string) => agent.delete(url).set('Origin', ORIGIN).set('X-CSRF-Token', csrf).send();
  return { agent, user, csrf, me: res.body.data, post, patch, put, del, get: (url: string) => agent.get(url) };
}

/** A verified user who owns a fresh workspace. */
export async function workspaceFor(t: TestApp, name = 'Leads Co') {
  const u = await signup(t);
  const res = await u.post('/api/v1/workspaces', { name }).expect(201);
  return { ...u, ws: res.body.data.workspaces.find((w: { name: string }) => w.name === name).id as string };
}

/** Adds a new verified user to the owner's workspace with the given role, through the real invitation flow. */
export async function memberOf(t: TestApp, owner: Awaited<ReturnType<typeof workspaceFor>>, role: 'admin' | 'member' | 'viewer') {
  const u = await signup(t);
  await owner.post(`/api/v1/workspaces/${owner.ws}/invitations`, { email: u.user.email, role }).expect(201);
  const mail = t.mailer.outbox.find((m) => m.to === u.user.email && m.subject.includes('invited'))!;
  await u.post('/api/v1/invitations/accept', { token: tokenFromMail(mail.text) }).expect(200);
  return { ...u, ws: owner.ws };
}
