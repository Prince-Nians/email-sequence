import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, memberOf, workspaceFor, type TestApp } from '../../test/harness';

let t: TestApp;
beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.app.close(); });
beforeEach(async () => { await t.reset(); });

type W = Awaited<ReturnType<typeof workspaceFor>>;
const url = (w: W) => `/api/v1/workspaces/${w.ws}/campaigns`;
const email = (id: string, subject = 'Hi {{first_name|there}}') => ({ id, type: 'email', config: { subject, body: 'Hello {{first_name|there}}' } });
const wait = (id: string) => ({ id, type: 'wait', config: { amount: '2', unit: 'days' } });
const settings = { timezone: 'Asia/Calcutta', days: ['Mon', 'Tue'], startTime: '09:00', endTime: '17:00', dailyLimit: 30, stopOnReply: true, trackOpens: false, trackClicks: false };

describe('saving a campaign draft', () => {
  it('creates, lists, reads, updates and deletes a draft, keeping the sequence exactly as saved', async () => {
    const w = await workspaceFor(t);
    const steps = [email('a'), wait('w'), { id: 'c', type: 'condition', config: { check: 'replied', value: '' }, yes: [{ id: 's', type: 'stop', config: {} }], no: [email('b', 'Following up')] }];
    const created = (await w.post(url(w), { name: 'Welcome series', steps, settings, trigger: { type: 'manual', config: {}, filter: null } }).expect(201)).body.data;
    expect(created).toMatchObject({ name: 'Welcome series', status: 'draft', version: 1, mailboxId: null, settings });
    expect(created.steps).toEqual(steps);

    const list = (await w.get(url(w)).expect(200)).body.data;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: created.id, name: 'Welcome series', status: 'draft', stepCount: 5, emailCount: 2 });

    const read = (await w.get(`${url(w)}/${created.id}`).expect(200)).body.data;
    expect(read.steps).toEqual(steps);

    const updated = (await w.put(`${url(w)}/${created.id}`, { name: 'Welcome series v2', steps: [email('a')], version: 1 }).expect(200)).body.data;
    expect(updated).toMatchObject({ name: 'Welcome series v2', version: 2 });
    expect(updated.steps).toEqual([email('a')]);
    expect(updated.settings).toBeNull(); // a save replaces the whole draft; what is not sent is cleared

    await w.del(`${url(w)}/${created.id}`).expect(200);
    await w.get(`${url(w)}/${created.id}`).expect(404);
    expect((await w.get(url(w)).expect(200)).body.data).toEqual([]);
    expect(await t.prisma.auditLog.count({ where: { action: { in: ['campaign.created', 'campaign.deleted'] } } })).toBe(2);
  });

  it('refuses to overwrite a newer save: two tabs cannot silently clobber each other', async () => {
    const w = await workspaceFor(t);
    const c = (await w.post(url(w), { name: 'Race', steps: [email('a')] }).expect(201)).body.data;
    await w.put(`${url(w)}/${c.id}`, { name: 'Tab one', steps: [email('a')], version: 1 }).expect(200);
    const stale = await w.put(`${url(w)}/${c.id}`, { name: 'Tab two (stale)', steps: [], version: 1 }).expect(409);
    expect(stale.body.error.message).toMatch(/saved from somewhere else/);
    expect((await w.get(`${url(w)}/${c.id}`).expect(200)).body.data.name).toBe('Tab one');
    await w.put(`${url(w)}/${c.id}`, { name: 'No version', steps: [] }).expect(400);
  });

  it('validates what it stores: step types, ids, size, schedule, and the mailbox', async () => {
    const w = await workspaceFor(t);
    const bad = async (body: object) => (await w.post(url(w), { name: 'x', ...body }).expect(400)).body.error;
    await bad({ name: '' });
    await bad({ steps: [{ id: 'x', type: 'teleport', config: {} }] });
    await bad({ steps: [email('same'), email('same')] });
    await bad({ steps: [{ id: 'x', type: 'email', config: { body: 'y'.repeat(20_001) } }] });
    await bad({ settings: { ...settings, startTime: 'nine' } });
    await bad({ mailboxId: '00000000-0000-4000-8000-000000000000' }); // not one of this workspace's mailboxes
    expect(await t.prisma.campaign.count()).toBe(0);
  });

  it('only lets a campaign use a mailbox from its own workspace', async () => {
    const a = await workspaceFor(t, 'Alpha');
    const b = await workspaceFor(t, 'Beta');
    const row = await t.prisma.mailbox.create({ data: { workspaceId: b.ws, email: 'b@example.test', smtpHost: 'smtp.x.test', smtpPort: 587, smtpSecurity: 'starttls', smtpUsername: 'b', imapHost: 'imap.x.test', imapPort: 993, imapSecurity: 'ssl', imapUsername: 'b' } });
    await a.post(url(a), { name: 'Uses B mailbox', mailboxId: row.id }).expect(400);
    const mine = await t.prisma.mailbox.create({ data: { workspaceId: a.ws, email: 'a@example.test', smtpHost: 'smtp.x.test', smtpPort: 587, smtpSecurity: 'starttls', smtpUsername: 'a', imapHost: 'imap.x.test', imapPort: 993, imapSecurity: 'ssl', imapUsername: 'a' } });
    const c = (await a.post(url(a), { name: 'Uses mine', mailboxId: mine.id }).expect(201)).body.data;
    expect(c.mailboxId).toBe(mine.id);
    // Removing the mailbox row leaves the campaign, with no mailbox.
    await t.prisma.mailbox.delete({ where: { id: mine.id } });
    expect((await a.get(`${url(a)}/${c.id}`).expect(200)).body.data.mailboxId).toBeNull();
  });

  it('is readable by everyone in the workspace, writable by members and above, and invisible to other workspaces', async () => {
    const owner = await workspaceFor(t, 'Alpha');
    const c = (await owner.post(url(owner), { name: 'Private' , steps: [email('a')] }).expect(201)).body.data;
    const viewer = await memberOf(t, owner, 'viewer');
    const member = await memberOf(t, owner, 'member');
    await viewer.get(url(owner)).expect(200);
    await viewer.get(`${url(owner)}/${c.id}`).expect(200);
    await viewer.post(url(owner), { name: 'x' }).expect(403);
    await viewer.put(`${url(owner)}/${c.id}`, { name: 'x', version: 1 }).expect(403);
    await viewer.del(`${url(owner)}/${c.id}`).expect(403);
    await member.put(`${url(owner)}/${c.id}`, { name: 'Edited by a member', steps: [email('a')], version: 1 }).expect(200);

    const other = await workspaceFor(t, 'Beta');
    await other.get(url(owner)).expect(404);
    await other.get(`${url(other)}/${c.id}`).expect(404);
    await other.put(`${url(other)}/${c.id}`, { name: 'x', version: 2 }).expect(404);
    await other.del(`${url(other)}/${c.id}`).expect(404);
    await t.agent().get(url(owner)).expect(401);
    expect((await owner.get(`${url(owner)}/${c.id}`).expect(200)).body.data.name).toBe('Edited by a member');
  });

  it('stops at the most campaigns a workspace may have; deleted ones do not count', async () => {
    const w = await workspaceFor(t);
    await t.prisma.campaign.createMany({ data: Array.from({ length: 200 }, (_, i) => ({ workspaceId: w.ws, name: `c${i}` })) });
    await w.post(url(w), { name: 'one too many' }).expect(400);
    await t.prisma.campaign.updateMany({ where: { workspaceId: w.ws, name: 'c0' }, data: { deletedAt: new Date() } });
    await w.post(url(w), { name: 'fits now' }).expect(201);
  });
});
