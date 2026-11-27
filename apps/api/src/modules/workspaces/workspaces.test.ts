import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, ORIGIN, signup, tokenFromMail, type TestApp } from '../../test/harness';

let t: TestApp;
beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.app.close(); });
beforeEach(async () => { await t.reset(); });

type U = Awaited<ReturnType<typeof signup>>;
const makeWorkspace = async (u: U, name = 'Acme Outreach') => {
  const res = await u.post('/api/v1/workspaces', { name, timezone: 'Asia/Kolkata' }).expect(201);
  return res.body.data.workspaces.find((w: { name: string }) => w.name === name).id as string;
};
const invite = async (owner: U, wsId: string, email: string, role = 'member') => {
  const res = await owner.post(`/api/v1/workspaces/${wsId}/invitations`, { email, role }).expect(201);
  const mail = t.mailer.outbox.find((m) => m.to === email)!;
  return { id: res.body.data.id as string, token: tokenFromMail(mail.text) };
};

describe('creating and switching workspaces', () => {
  it('makes the creator the owner and the active workspace', async () => {
    const u = await signup(t);
    const res = await u.post('/api/v1/workspaces', { name: 'Acme Outreach', timezone: 'Asia/Kolkata', onboarding: { role: 'founder', channels: 'multichannel' } }).expect(201);
    expect(res.body.data.workspaces).toHaveLength(1);
    expect(res.body.data.workspaces[0]).toMatchObject({ name: 'Acme Outreach', role: 'owner', timezone: 'Asia/Kolkata' });
    expect(res.body.data.activeWorkspaceId).toBe(res.body.data.workspaces[0].id);
    expect((await u.get('/api/v1/me')).body.data.activeWorkspaceId).toBe(res.body.data.workspaces[0].id);
  });
  it('rejects bad input and unknown onboarding keys', async () => {
    const u = await signup(t);
    await u.post('/api/v1/workspaces', { name: 'A' }).expect(400);
    await u.post('/api/v1/workspaces', { name: 'Fine name', timezone: 'Mars/Base' }).expect(400);
    await u.post('/api/v1/workspaces', { name: 'Fine name', onboarding: { role: 'founder', isOwner: true } }).expect(400);
  });
});

describe('tenant isolation', () => {
  it("never lets one user read or change another workspace's data", async () => {
    const a = await signup(t);
    const b = await signup(t);
    const wsA = await makeWorkspace(a);
    await makeWorkspace(b, 'Other Team');
    for (const call of [
      () => b.get(`/api/v1/workspaces/${wsA}`),
      () => b.get(`/api/v1/workspaces/${wsA}/members`),
      () => b.get(`/api/v1/workspaces/${wsA}/invitations`),
      () => b.patch(`/api/v1/workspaces/${wsA}`, { name: 'Hijacked' }),
      () => b.post(`/api/v1/workspaces/${wsA}/invitations`, { email: 'x@example.com', role: 'member' }),
      () => b.post(`/api/v1/workspaces/${wsA}/switch`),
      () => b.del(`/api/v1/workspaces/${wsA}/members/${a.me.user.id}`),
    ]) {
      const res = await call();
      expect(res.status).toBe(404);
      expect(res.body.error.message).toBe('Workspace not found.');
    }
    expect((await a.get(`/api/v1/workspaces/${wsA}`).expect(200)).body.data.name).toBe('Acme Outreach');
    expect((await b.get('/api/v1/workspaces')).body.data.map((w: { id: string }) => w.id)).not.toContain(wsA);
  });
  it('returns 404 for malformed ids instead of erroring', async () => {
    const u = await signup(t);
    await u.get('/api/v1/workspaces/not-a-uuid').expect(404);
    await u.get('/api/v1/workspaces/00000000-0000-0000-0000-000000000000').expect(404);
  });
  it('requires a session for everything', async () => {
    const ghost = t.agent();
    await ghost.get('/api/v1/workspaces').expect(401);
    await ghost.post('/api/v1/workspaces').set('Origin', ORIGIN).send({ name: 'No Session' }).expect(401);
  });
});

describe('roles and permissions', () => {
  it('enforces the permission matrix on workspace settings and invitations', async () => {
    const owner = await signup(t);
    const ws = await makeWorkspace(owner);
    const member = await signup(t);
    const viewer = await signup(t);
    for (const [u, role] of [[member, 'member'], [viewer, 'viewer']] as const) {
      const { token } = await invite(owner, ws, u.user.email, role);
      await u.post('/api/v1/invitations/accept', { token }).expect(200);
    }
    await member.patch(`/api/v1/workspaces/${ws}`, { name: 'Nope' }).expect(403);
    await member.post(`/api/v1/workspaces/${ws}/invitations`, { email: 'z@example.com', role: 'member' }).expect(403);
    await viewer.get(`/api/v1/workspaces/${ws}/members`).expect(200);
    await viewer.get(`/api/v1/workspaces/${ws}/invitations`).expect(403);
    await owner.patch(`/api/v1/workspaces/${ws}`, { name: 'Renamed' }).expect(200);
  });
  it('lets only owners manage owners, and never removes the last owner', async () => {
    const owner = await signup(t);
    const ws = await makeWorkspace(owner);
    const admin = await signup(t);
    const { token } = await invite(owner, ws, admin.user.email, 'admin');
    await admin.post('/api/v1/invitations/accept', { token }).expect(200);

    await admin.patch(`/api/v1/workspaces/${ws}/members/${admin.me.user.id}`, { role: 'owner' }).expect(403);
    await admin.patch(`/api/v1/workspaces/${ws}/members/${owner.me.user.id}`, { role: 'member' }).expect(403);
    await admin.del(`/api/v1/workspaces/${ws}/members/${owner.me.user.id}`).expect(403);

    const lastOwner = await owner.patch(`/api/v1/workspaces/${ws}/members/${owner.me.user.id}`, { role: 'admin' }).expect(409);
    expect(lastOwner.body.error.message).toMatch(/at least one owner/);
    await owner.del(`/api/v1/workspaces/${ws}/members/${owner.me.user.id}`).expect(409);

    await owner.patch(`/api/v1/workspaces/${ws}/members/${admin.me.user.id}`, { role: 'owner' }).expect(200);
    await owner.del(`/api/v1/workspaces/${ws}/members/${owner.me.user.id}`).expect(200); // leaving is fine with another owner
    await owner.get(`/api/v1/workspaces/${ws}`).expect(404);
  });
  it('removes a member and takes their access with it', async () => {
    const owner = await signup(t);
    const ws = await makeWorkspace(owner);
    const m = await signup(t);
    const { token } = await invite(owner, ws, m.user.email);
    await m.post('/api/v1/invitations/accept', { token }).expect(200);
    await m.get(`/api/v1/workspaces/${ws}`).expect(200);
    await owner.del(`/api/v1/workspaces/${ws}/members/${m.me.user.id}`).expect(200);
    await m.get(`/api/v1/workspaces/${ws}`).expect(404);
  });
});

describe('invitations', () => {
  it('previews, accepts once, and cannot be reused', async () => {
    const owner = await signup(t);
    const ws = await makeWorkspace(owner);
    const guest = await signup(t);
    const { token } = await invite(owner, ws, guest.user.email, 'admin');
    const preview = await t.agent().get(`/api/v1/invitations/preview?token=${token}`).expect(200);
    expect(preview.body.data).toEqual({ workspaceName: 'Acme Outreach', role: 'admin', email: guest.user.email });
    const accepted = await guest.post('/api/v1/invitations/accept', { token }).expect(200);
    expect(accepted.body.data.workspaces[0]).toMatchObject({ name: 'Acme Outreach', role: 'admin' });
    await guest.post('/api/v1/invitations/accept', { token }).expect(400);
    await t.agent().get(`/api/v1/invitations/preview?token=${token}`).expect(400);
  });
  it('rejects the wrong account, revoked and replaced invitations', async () => {
    const owner = await signup(t);
    const ws = await makeWorkspace(owner);
    const guest = await signup(t);
    const stranger = await signup(t);
    const first = await invite(owner, ws, guest.user.email);
    await stranger.post('/api/v1/invitations/accept', { token: first.token }).expect(403);
    const second = await invite(owner, ws, guest.user.email, 'viewer'); // replaces the first
    await guest.post('/api/v1/invitations/accept', { token: first.token }).expect(400);
    await owner.del(`/api/v1/workspaces/${ws}/invitations/${second.id}`).expect(200);
    await guest.post('/api/v1/invitations/accept', { token: second.token }).expect(400);
  });
  it('refuses to invite someone already in the workspace and refuses the owner role', async () => {
    const owner = await signup(t);
    const ws = await makeWorkspace(owner);
    await owner.post(`/api/v1/workspaces/${ws}/invitations`, { email: owner.user.email, role: 'member' }).expect(409);
    await owner.post(`/api/v1/workspaces/${ws}/invitations`, { email: 'new@example.com', role: 'owner' }).expect(400);
  });
  it('never exposes the raw token in list responses or the database', async () => {
    const owner = await signup(t);
    const ws = await makeWorkspace(owner);
    const { token } = await invite(owner, ws, 'someone@example.com');
    const list = await owner.get(`/api/v1/workspaces/${ws}/invitations`).expect(200);
    expect(JSON.stringify(list.body)).not.toContain(token);
    expect(await t.prisma.invitation.count({ where: { tokenHash: token } })).toBe(0);
  });
});

describe('audit trail', () => {
  it('records workspace and membership changes with the actor', async () => {
    const owner = await signup(t);
    const ws = await makeWorkspace(owner);
    const guest = await signup(t);
    const { token } = await invite(owner, ws, guest.user.email);
    await guest.post('/api/v1/invitations/accept', { token }).expect(200);
    const actions = (await t.prisma.auditLog.findMany({ where: { workspaceId: ws }, orderBy: { createdAt: 'asc' } })).map((l) => l.action);
    expect(actions).toEqual(['workspace.create', 'invitation.create', 'invitation.accept']);
  });
});
