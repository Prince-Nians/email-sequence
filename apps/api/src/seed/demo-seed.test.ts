import { LEAD_STATUSES, emailSchema } from '@niansmail/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, signup, workspaceFor, type TestApp } from '../test/harness';
import { buildDemoDataset, DEMO_EMAIL_SUFFIX } from './demo-fixture';
import { applyDemoSeed, planDemoSeed, removeDemoData, resolveTarget } from './demo-seed';
import { describeDatabase, parseArgs } from './seed-demo';

let t: TestApp;
beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.app.close(); });
beforeEach(async () => { await t.reset(); });

const NOW = new Date('2026-11-27T12:00:00Z');
const ds = buildDemoDataset(NOW);
const base = (w: { ws: string }) => `/api/v1/workspaces/${w.ws}`;
const target = (w: { ws: string; me: { user: { id: string } } }) => ({ workspaceId: w.ws, userId: w.me.user.id });

describe('the demo dataset itself', () => {
  it('only contains addresses that can never reach a real mailbox, and valid data', () => {
    expect(ds.leads).toHaveLength(36);
    expect(new Set(ds.leads.map((l) => l.email)).size).toBe(36);
    for (const l of ds.leads) {
      expect(l.email.endsWith(DEMO_EMAIL_SUFFIX)).toBe(true);
      expect(emailSchema.safeParse(l.email).success, l.email).toBe(true);
      expect(LEAD_STATUSES).toContain(l.status);
      expect(l.createdAt.getTime()).toBeLessThanOrEqual(NOW.getTime());
      if (l.lastActivityAt) expect(l.lastActivityAt.getTime()).toBeLessThanOrEqual(NOW.getTime());
      for (const n of l.tags) expect(ds.tags).toContain(n);
      for (const n of l.lists) expect(ds.lists).toContain(n);
      for (const [key, value] of Object.entries(l.custom)) {
        const def = ds.customFields.find((f) => f.key === key)!;
        expect(def, key).toBeDefined();
        if (def.type === 'number') expect(Number.isFinite(value)).toBe(true);
        if (def.type === 'boolean') expect(typeof value).toBe('boolean');
        if (def.type === 'date') expect(Number.isNaN(Date.parse(String(value)))).toBe(false);
      }
    }
  });
});

describe('seeding a workspace', () => {
  it('creates the data once, shows up through the real API, and a second run changes nothing', async () => {
    const w = await workspaceFor(t);
    const plan = await planDemoSeed(t.prisma, w.ws, ds);
    expect(plan).toMatchObject({ leads: 36, skippedLeads: 0, customFields: 4, tags: 4, lists: 3, segments: 4, templates: ds.templates.length });
    expect(await t.prisma.lead.count({ where: { workspaceId: w.ws } })).toBe(0); // planning wrote nothing

    const done = await applyDemoSeed(t.prisma, target(w), ds);
    expect(done).toMatchObject({ leads: 36, customFields: 4, tags: 4, lists: 3, segments: 4, templates: ds.templates.length });
    const templates = (await w.get(`${base(w)}/templates`).expect(200)).body.data as { name: string; subject: string }[];
    expect(templates.map((x) => x.name).sort()).toEqual(ds.templates.map((x) => x.name).sort());

    const list = (await w.get(`${base(w)}/leads?total=1&limit=100`).expect(200)).body;
    expect(list.meta.total).toBe(36);
    expect(list.data.every((l: { source: string }) => l.source === 'demo')).toBe(true);

    // Segments and lists show the same counts the fixture says they should.
    const segs = (await w.get(`${base(w)}/segments`).expect(200)).body.data as { name: string; count: number }[];
    const count = (name: string) => segs.find((s) => s.name === name)!.count;
    expect(count('Large teams')).toBe(ds.leads.filter((l) => (l.custom.seats as number) > 20).length);
    expect(count('United Kingdom')).toBe(ds.leads.filter((l) => l.country === 'United Kingdom').length);
    expect(count('Warm leads')).toBe(ds.leads.filter((l) => l.status === 'replied' || l.status === 'interested').length);
    expect(count('Customers')).toBe(ds.leads.filter((l) => l.custom.is_customer === true).length);
    const lists = (await w.get(`${base(w)}/lists`).expect(200)).body.data as { name: string; count: number }[];
    for (const name of ds.lists) expect(lists.find((x) => x.name === name)!.count).toBe(ds.leads.filter((l) => l.lists.includes(name)).length);

    // A lead profile has a timeline, owner, tags, notes.
    const noted = ds.leads.find((l) => l.note)!;
    const profile = (await w.get(`${base(w)}/leads/${list.data.find((l: { email: string }) => l.email === noted.email).id}`).expect(200)).body.data;
    expect(profile.notes[0].body).toBe(noted.note);
    expect(profile.activity.map((a: { type: string }) => a.type)).toContain('created');

    const again = await applyDemoSeed(t.prisma, target(w), ds);
    expect(again).toMatchObject({ leads: 0, skippedLeads: 36, customFields: 0, tags: 0, lists: 0, segments: 0, templates: 0 });
    expect(await t.prisma.emailTemplate.count({ where: { workspaceId: w.ws } })).toBe(ds.templates.length);
    expect(await t.prisma.lead.count({ where: { workspaceId: w.ws } })).toBe(36);
  });

  it('writes only into the chosen workspace and leaves other workspaces alone', async () => {
    const a = await workspaceFor(t, 'Seeded Co');
    const b = await workspaceFor(t, 'Other Co');
    const sameEmail = ds.leads[0]!.email;
    await b.post(`${base(b)}/leads`, { email: sameEmail, firstName: 'Mine' }).expect(201);

    expect((await planDemoSeed(t.prisma, a.ws, ds)).leads).toBe(36); // the preview must not count another workspace's lead as already present
    await applyDemoSeed(t.prisma, target(a), ds);
    expect(await t.prisma.lead.count({ where: { workspaceId: a.ws } })).toBe(36); // the same address in another workspace does not count as "already there"
    expect(await t.prisma.lead.count({ where: { workspaceId: b.ws } })).toBe(1);
    expect((await t.prisma.lead.findFirstOrThrow({ where: { workspaceId: b.ws } })).firstName).toBe('Mine');
    expect(await t.prisma.list.count({ where: { workspaceId: b.ws } })).toBe(0);
    expect(await t.prisma.customFieldDef.count({ where: { workspaceId: b.ws } })).toBe(0);
  });

  it('never overwrites a lead that already exists, and refuses a custom field of a different type', async () => {
    const w = await workspaceFor(t);
    const mine = ds.leads[3]!;
    await w.post(`${base(w)}/leads`, { email: mine.email, firstName: 'Keep me' }).expect(201);
    const done = await applyDemoSeed(t.prisma, target(w), ds);
    expect(done).toMatchObject({ leads: 35, skippedLeads: 1 });
    const row = await t.prisma.lead.findUniqueOrThrow({ where: { workspaceId_email: { workspaceId: w.ws, email: mine.email } } });
    expect(row).toMatchObject({ firstName: 'Keep me', source: null });

    const x = await workspaceFor(t, 'Typed Co');
    await x.post(`${base(x)}/custom-fields`, { key: 'seats', label: 'Seats', type: 'text' }).expect(201);
    await expect(applyDemoSeed(t.prisma, target(x), ds)).rejects.toThrow(/already exists as text/);
    expect(await t.prisma.lead.count({ where: { workspaceId: x.ws } })).toBe(0); // nothing was written
  });
});

describe('removing demo data', () => {
  it('removes only the demo leads and what only they used, never a real lead or list', async () => {
    const w = await workspaceFor(t);
    await applyDemoSeed(t.prisma, target(w), ds);
    const real = (await w.post(`${base(w)}/leads`, { email: 'real.person@acme.test', firstName: 'Real' }).expect(201)).body.data;
    // Marked as demo but at a real-looking address: the .example rule must protect it.
    await w.post(`${base(w)}/leads`, { email: 'tagged.demo@acme.test', source: 'demo' }).expect(201);
    const q4 = (await t.prisma.list.findFirstOrThrow({ where: { workspaceId: w.ws, name: 'Q4 targets' } })).id;
    await t.prisma.listLead.create({ data: { listId: q4, leadId: real.id } }); // a real lead now sits in a demo list

    const preview = await removeDemoData(t.prisma, w.ws, ds, { apply: false });
    expect(preview).toMatchObject({ leads: 36, segments: 4 });
    expect(await t.prisma.lead.count({ where: { workspaceId: w.ws } })).toBe(38); // preview deleted nothing

    const done = await removeDemoData(t.prisma, w.ws, ds, { apply: true });
    expect(done.leads).toBe(36);
    expect((await t.prisma.lead.findMany({ where: { workspaceId: w.ws }, select: { email: true }, orderBy: { email: 'asc' } })).map((l) => l.email)).toEqual(['real.person@acme.test', 'tagged.demo@acme.test']);
    const lists = (await t.prisma.list.findMany({ where: { workspaceId: w.ws }, select: { name: true } })).map((l) => l.name);
    expect(lists).toEqual(['Q4 targets']); // kept: it holds a real lead; the other two were only demo
    expect(await t.prisma.segment.count({ where: { workspaceId: w.ws } })).toBe(0);
    expect(await t.prisma.customFieldDef.count({ where: { workspaceId: w.ws } })).toBe(0);
    expect(await t.prisma.emailTemplate.count({ where: { workspaceId: w.ws } })).toBe(0);
  });

  it('keeps a custom field that real leads have values in, and a segment someone edited', async () => {
    const w = await workspaceFor(t);
    await applyDemoSeed(t.prisma, target(w), ds);
    await w.post(`${base(w)}/leads`, { email: 'real@acme.test', custom: { seats: 7 } }).expect(201);
    const seg = await t.prisma.segment.findFirstOrThrow({ where: { workspaceId: w.ws, name: 'Large teams' } });
    await t.prisma.segment.update({ where: { id: seg.id }, data: { filter: { type: 'group', op: 'AND', children: [{ type: 'rule', field: 'custom.seats', operator: 'gt', value: 99 }] } } });

    await removeDemoData(t.prisma, w.ws, ds, { apply: true });
    expect((await t.prisma.customFieldDef.findMany({ where: { workspaceId: w.ws } })).map((f) => f.key)).toEqual(['seats']);
    expect((await t.prisma.segment.findMany({ where: { workspaceId: w.ws } })).map((s) => s.name)).toEqual(['Large teams']);
  });
});

describe('starter templates in the demo', () => {
  it('are part of the dataset, valid, and never overwrite a template that already has the same name', async () => {
    expect(ds.templates.length).toBeGreaterThanOrEqual(10);
    const w = await workspaceFor(t);
    await w.post(`${base(w)}/templates`, { name: 'short intro', subject: 'Mine', body: 'my own wording' }).expect(201);
    const plan = await planDemoSeed(t.prisma, w.ws, ds);
    expect(plan.templates).toBe(ds.templates.length - 1);
    await applyDemoSeed(t.prisma, target(w), ds);
    const mine = await t.prisma.emailTemplate.findFirstOrThrow({ where: { workspaceId: w.ws, name: 'short intro' } });
    expect(mine.body).toBe('my own wording');
    expect(await t.prisma.emailTemplate.count({ where: { workspaceId: w.ws } })).toBe(ds.templates.length);
  });

  it('are removed only while unchanged: an edited starter, and a template of the user\'s own, stay', async () => {
    const w = await workspaceFor(t);
    await applyDemoSeed(t.prisma, target(w), ds);
    await w.post(`${base(w)}/templates`, { name: 'My own', subject: 'Mine', body: 'mine' }).expect(201);
    const edited = await t.prisma.emailTemplate.findFirstOrThrow({ where: { workspaceId: w.ws, name: 'Gentle bump' } });
    await t.prisma.emailTemplate.update({ where: { id: edited.id }, data: { body: edited.body + '\n\nP.S. I edited this.' } });

    const preview = await removeDemoData(t.prisma, w.ws, ds, { apply: false });
    expect(preview.templates).toBe(ds.templates.length - 1);
    expect(await t.prisma.emailTemplate.count({ where: { workspaceId: w.ws } })).toBe(ds.templates.length + 1); // a preview deletes nothing

    await removeDemoData(t.prisma, w.ws, ds, { apply: true });
    expect((await t.prisma.emailTemplate.findMany({ where: { workspaceId: w.ws }, select: { name: true }, orderBy: { name: 'asc' } })).map((x) => x.name)).toEqual(['Gentle bump', 'My own']);
  });
});

describe('choosing the target', () => {
  it('needs an existing owner or admin account and never creates one', async () => {
    await expect(resolveTarget(t.prisma, { email: 'nobody@example.com' })).rejects.toThrow(/No account with the email/);
    expect(await t.prisma.user.count({ where: { email: 'nobody@example.com' } })).toBe(0);

    const owner = await workspaceFor(t, 'Solo Co');
    const r = await resolveTarget(t.prisma, { email: owner.user.email.toUpperCase() });
    expect(r).toMatchObject({ workspaceId: owner.ws, role: 'owner', workspaceName: 'Solo Co' });

    // A plain member of someone else's workspace is not enough.
    const member = await signup(t);
    await owner.post(`${base(owner)}/invitations`, { email: member.user.email, role: 'member' }).expect(201);
    const mail = t.mailer.outbox.find((m) => m.to === member.user.email && m.subject.includes('invited'))!;
    await member.post('/api/v1/invitations/accept', { token: /token=([A-Za-z0-9_-]+)/.exec(mail.text)![1] }).expect(200);
    await expect(resolveTarget(t.prisma, { email: member.user.email })).rejects.toThrow(/does not own or administer/);
  });

  it('asks which workspace when there are several', async () => {
    const owner = await workspaceFor(t, 'First Co');
    const second = (await owner.post('/api/v1/workspaces', { name: 'Second Co' }).expect(201)).body.data.workspaces.find((x: { name: string }) => x.name === 'Second Co').id as string;
    await expect(resolveTarget(t.prisma, { email: owner.user.email })).rejects.toThrow(/several workspaces/);
    expect((await resolveTarget(t.prisma, { email: owner.user.email, workspace: second })).workspaceName).toBe('Second Co');
    await expect(resolveTarget(t.prisma, { email: owner.user.email, workspace: 'no-such-workspace' })).rejects.toThrow(/not an owner or admin of a workspace matching/);
  });
});

describe('command line', () => {
  it('parses options and rejects mistakes before touching a database', () => {
    expect(parseArgs(['--', '--email', 'a@b.co', '--apply'])).toMatchObject({ email: 'a@b.co', apply: true, remove: false });
    expect(parseArgs(['--email', 'a@b.co', '--workspace', 'acme', '--remove'])).toMatchObject({ workspace: 'acme', remove: true, apply: false });
    expect(() => parseArgs(['--email'])).toThrow(/needs a value/);
    expect(() => parseArgs(['--email', '--apply'])).toThrow(/needs a value/);
    expect(() => parseArgs(['--aply'])).toThrow(/Unknown option/);
  });
  it('shows the host and database but never the credentials', () => {
    const shown = describeDatabase('postgresql://neondb_owner:s3cret-pass@ep-example-123.us-east-2.aws.neon.tech/neondb?sslmode=require');
    expect(shown).toBe('ep-example-123.us-east-2.aws.neon.tech / neondb');
    expect(shown).not.toMatch(/s3cret|neondb_owner/);
  });
});