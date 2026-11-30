import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MAX_TEMPLATES_PER_WORKSPACE, STARTER_TEMPLATES } from '@niansmail/shared';
import { createTestApp, memberOf, workspaceFor, type TestApp } from '../../test/harness';

let t: TestApp;
beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.app.close(); });
beforeEach(async () => { await t.reset(); });

type W = Awaited<ReturnType<typeof workspaceFor>>;
const url = (w: W) => `/api/v1/workspaces/${w.ws}/templates`;
const tpl = (over: object = {}) => ({ name: 'Intro', category: 'Cold outreach', subject: 'Hi {{first_name|there}}', body: 'Hello {{first_name|there}},\n\nBody.', ...over });

describe('email templates', () => {
  it('creates, lists, reads, updates and deletes a template, keeping the body exactly as written', async () => {
    const w = await workspaceFor(t);
    const body = 'Hi {{first_name|there}},\n\n  Indented line\n\nBest,\nSam';
    const created = (await w.post(url(w), tpl({ body })).expect(201)).body.data;
    expect(created).toMatchObject({ name: 'Intro', category: 'Cold outreach', subject: 'Hi {{first_name|there}}' });
    expect(created.body).toBe(body);
    expect((await w.get(url(w)).expect(200)).body.data.map((x: { id: string }) => x.id)).toEqual([created.id]);
    expect((await w.get(`${url(w)}/${created.id}`).expect(200)).body.data.body).toBe(body);

    const updated = (await w.put(`${url(w)}/${created.id}`, tpl({ name: 'Intro v2', category: 'Follow-up', body: 'New body' })).expect(200)).body.data;
    expect(updated).toMatchObject({ name: 'Intro v2', category: 'Follow-up', body: 'New body' });

    await w.del(`${url(w)}/${created.id}`).expect(200);
    await w.get(`${url(w)}/${created.id}`).expect(404);
    expect((await w.get(url(w)).expect(200)).body.data).toEqual([]);
    expect(await t.prisma.auditLog.count({ where: { action: { in: ['template.created', 'template.deleted'] } } })).toBe(2);
  });

  it('keeps names unique ignoring case, and frees a name when its template is deleted', async () => {
    const w = await workspaceFor(t);
    const a = (await w.post(url(w), tpl({ name: 'Follow up' })).expect(201)).body.data;
    await w.post(url(w), tpl({ name: 'follow UP' })).expect(409);
    const b = (await w.post(url(w), tpl({ name: 'Other' })).expect(201)).body.data;
    await w.put(`${url(w)}/${b.id}`, tpl({ name: 'FOLLOW up' })).expect(409);
    await w.put(`${url(w)}/${a.id}`, tpl({ name: 'FOLLOW UP' })).expect(200); // its own name, in another case
    await w.del(`${url(w)}/${a.id}`).expect(200);
    await w.post(url(w), tpl({ name: 'Follow up' })).expect(201);
  });

  it('validates what it stores', async () => {
    const w = await workspaceFor(t);
    const bad = async (over: object) => (await w.post(url(w), tpl(over)).expect(400)).body.error;
    expect((await bad({ name: '' })).details[0].path).toBe('name');
    expect((await bad({ subject: 'a\nb' })).details[0].path).toBe('subject');
    expect((await bad({ body: '' })).details[0].path).toBe('body');
    expect((await bad({ category: 'Spam' })).details[0].path).toBe('category');
    expect((await bad({ body: 'x'.repeat(20_001) })).details[0].path).toBe('body');
    expect(await t.prisma.emailTemplate.count()).toBe(0);
  });

  it('is readable by everyone in the workspace, writable by members and above, and invisible to other workspaces', async () => {
    const owner = await workspaceFor(t, 'Alpha');
    const created = (await owner.post(url(owner), tpl()).expect(201)).body.data;
    const viewer = await memberOf(t, owner, 'viewer');
    const member = await memberOf(t, owner, 'member');
    await viewer.get(url(owner)).expect(200);
    await viewer.post(url(owner), tpl({ name: 'x' })).expect(403);
    await viewer.put(`${url(owner)}/${created.id}`, tpl()).expect(403);
    await viewer.del(`${url(owner)}/${created.id}`).expect(403);
    await viewer.post(`${url(owner)}/starters`, { ids: ['intro-short'] }).expect(403);
    await member.post(url(owner), tpl({ name: 'By a member' })).expect(201);

    const other = await workspaceFor(t, 'Beta');
    await other.get(url(owner)).expect(404);
    await other.get(`${url(other)}/${created.id}`).expect(404);
    await other.put(`${url(other)}/${created.id}`, tpl()).expect(404);
    await other.del(`${url(other)}/${created.id}`).expect(404);
    await t.agent().get(url(owner)).expect(401);
    expect((await other.get(url(other)).expect(200)).body.data).toEqual([]);
  });

  it('stops at the most templates a workspace may have', async () => {
    const w = await workspaceFor(t);
    await t.prisma.emailTemplate.createMany({ data: Array.from({ length: MAX_TEMPLATES_PER_WORKSPACE }, (_, i) => ({ workspaceId: w.ws, name: `t${i}`, subject: 's', body: 'b' })) });
    await w.post(url(w), tpl({ name: 'one too many' })).expect(400);
    await w.post(`${url(w)}/starters`, { ids: ['intro-short'] }).expect(400);
  });
});

describe('adding the starter templates', () => {
  it('copies the chosen starters into the workspace, exactly as written, and records it', async () => {
    const w = await workspaceFor(t);
    const res = (await w.post(`${url(w)}/starters`, { ids: ['intro-short', 'followup-bump'] }).expect(200)).body.data;
    expect(res.added.map((x: { name: string }) => x.name).sort()).toEqual(['Gentle bump', 'Short intro']);
    expect(res.skipped).toEqual([]);
    const starter = STARTER_TEMPLATES.find((s) => s.id === 'intro-short')!;
    const saved = res.added.find((x: { name: string }) => x.name === 'Short intro');
    expect(saved).toMatchObject({ category: 'Cold outreach', subject: starter.subject, body: starter.body });
    expect(await t.prisma.auditLog.count({ where: { action: 'template.starters_added' } })).toBe(1);
  });

  it('adds all of them, never overwrites one that exists (even edited, even in another case) and never duplicates', async () => {
    const w = await workspaceFor(t);
    await w.post(url(w), tpl({ name: 'SHORT INTRO', body: 'my own wording' })).expect(201);
    const all = STARTER_TEMPLATES.map((s) => s.id);
    const first = (await w.post(`${url(w)}/starters`, { ids: all }).expect(200)).body.data;
    expect(first.added).toHaveLength(all.length - 1);
    expect(first.skipped).toEqual(['Short intro']);
    const again = (await w.post(`${url(w)}/starters`, { ids: all }).expect(200)).body.data;
    expect(again.added).toEqual([]);
    expect(again.skipped).toHaveLength(all.length);
    const mine = await t.prisma.emailTemplate.findFirstOrThrow({ where: { name: 'SHORT INTRO' } });
    expect(mine.body).toBe('my own wording');
    expect(await t.prisma.emailTemplate.count()).toBe(all.length);
  });

  it('refuses an id it does not know, and adds nothing', async () => {
    const w = await workspaceFor(t);
    const res = await w.post(`${url(w)}/starters`, { ids: ['intro-short', 'made-up'] }).expect(400);
    expect(res.body.error.message).toMatch(/Unknown starter template: made-up/);
    await w.post(`${url(w)}/starters`, { ids: [] }).expect(400);
    expect(await t.prisma.emailTemplate.count()).toBe(0);
  });
});
