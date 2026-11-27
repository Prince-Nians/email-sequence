import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, memberOf, workspaceFor, type TestApp } from '../../test/harness';

let t: TestApp;
beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.app.close(); });
beforeEach(async () => { await t.reset(); });

type W = Awaited<ReturnType<typeof workspaceFor>>;
const base = (w: W) => `/api/v1/workspaces/${w.ws}`;
const addLead = async (w: W, over: object = {}) => (await w.post(`${base(w)}/leads`, { email: `l${Math.random().toString(36).slice(2, 9)}@example.com`, ...over }).expect(201)).body.data;
const ids = (r: { body: { data: { id: string }[] } }) => r.body.data.map((l) => l.id);

describe('lead CRUD', () => {
  it('creates, reads, updates and deletes a lead with tags, custom fields and a timeline', async () => {
    const w = await workspaceFor(t);
    await w.post(`${base(w)}/custom-fields`, { key: 'seats', label: 'Seats', type: 'number' }).expect(201);
    const lead = await addLead(w, { email: ' Ada@Example.com ', firstName: 'Ada', company: 'Acme', tags: ['VIP', 'saas'], custom: { seats: '12' } });
    expect(lead).toMatchObject({ email: 'ada@example.com', firstName: 'Ada', status: 'new', custom: { seats: 12 }, tags: ['saas', 'VIP'] });

    const patched = await w.patch(`${base(w)}/leads/${lead.id}`, { status: 'interested', jobTitle: 'CTO', custom: { seats: 20 } }).expect(200);
    expect(patched.body.data).toMatchObject({ status: 'interested', jobTitle: 'CTO', custom: { seats: 20 } });
    await w.post(`${base(w)}/leads/${lead.id}/notes`, { body: 'Met at the conference' }).expect(201);

    const full = (await w.get(`${base(w)}/leads/${lead.id}`).expect(200)).body.data;
    expect(full.notes[0]).toMatchObject({ body: 'Met at the conference', author: 'Test User' });
    expect(full.activity.map((a: { type: string }) => a.type)).toEqual(expect.arrayContaining(['created', 'status_changed', 'updated', 'note_added']));

    await w.del(`${base(w)}/leads/${lead.id}`).expect(200);
    await w.get(`${base(w)}/leads/${lead.id}`).expect(404);
  });

  it('records only the fields that actually changed in the activity timeline', async () => {
    const w = await workspaceFor(t);
    await w.post(`${base(w)}/custom-fields`, { key: 'seats', label: 'Seats', type: 'number' }).expect(201);
    const lead = await addLead(w, { email: 'diff@example.com', firstName: 'Dee', custom: { seats: 5 } });
    const updatedFields = async () => ((await w.get(`${base(w)}/leads/${lead.id}`).expect(200)).body.data.activity as { type: string; data: { fields?: string[] } }[]).filter((a) => a.type === 'updated').map((a) => a.data.fields);

    // Re-sending the same values (as the web form does) is not a change.
    await w.patch(`${base(w)}/leads/${lead.id}`, { firstName: 'Dee', ownerId: null, custom: { seats: 5 } }).expect(200);
    expect(await updatedFields()).toEqual([]);

    await w.patch(`${base(w)}/leads/${lead.id}`, { jobTitle: 'CFO', custom: { seats: 9 } }).expect(200);
    expect(await updatedFields()).toEqual([['jobTitle', 'custom.seats']]);
  });

  it('treats list and segment names as the same when only the case differs', async () => {
    const w = await workspaceFor(t);
    const list = (await w.post(`${base(w)}/lists`, { name: 'Q4 targets' }).expect(201)).body.data;
    await w.post(`${base(w)}/lists`, { name: 'q4 TARGETS' }).expect(409);
    await w.patch(`${base(w)}/lists/${list.id}`, { name: 'Q4 TARGETS' }).expect(200); // renaming to its own name in another case is fine
    const other = (await w.post(`${base(w)}/lists`, { name: 'Other' }).expect(201)).body.data;
    await w.patch(`${base(w)}/lists/${other.id}`, { name: 'q4 targets' }).expect(409);

    const filter = { type: 'rule', field: 'company', operator: 'contains', value: 'acme' };
    await w.post(`${base(w)}/segments`, { name: 'Acme people', filter }).expect(201);
    await w.post(`${base(w)}/segments`, { name: 'ACME PEOPLE', filter }).expect(409);
  });

  it('rejects duplicates, restores a deleted lead on re-add, and validates fields', async () => {
    const w = await workspaceFor(t);
    const a = await addLead(w, { email: 'dup@example.com', firstName: 'Old' });
    await w.post(`${base(w)}/leads`, { email: 'DUP@example.com' }).expect(409);
    await w.del(`${base(w)}/leads/${a.id}`).expect(200);
    const again = await addLead(w, { email: 'dup@example.com', firstName: 'New' });
    expect(again.id).toBe(a.id); // same row, restored
    expect(again.firstName).toBe('New');
    await w.post(`${base(w)}/leads`, { email: 'not-an-email' }).expect(400);
    await w.post(`${base(w)}/leads`, { email: 'x@example.com', firstName: 'A\r\nB' }).expect(400);
    await w.post(`${base(w)}/leads`, { email: 'y@example.com', custom: { nope: 1 } }).expect(400);
  });

  it('coerces custom values to their declared type and refuses bad ones', async () => {
    const w = await workspaceFor(t);
    await w.post(`${base(w)}/custom-fields`, { key: 'renewal', label: 'Renewal', type: 'date' }).expect(201);
    await w.post(`${base(w)}/custom-fields`, { key: 'vip', label: 'VIP', type: 'boolean' }).expect(201);
    const l = await addLead(w, { custom: { renewal: '2026-05-01', vip: 'true' } });
    expect(l.custom).toEqual({ renewal: '2026-05-01T00:00:00.000Z', vip: true });
    await w.patch(`${base(w)}/leads/${l.id}`, { custom: { renewal: 'next week' } }).expect(400);
    await w.patch(`${base(w)}/leads/${l.id}`, { custom: { vip: 'maybe' } }).expect(400);
    const cleared = await w.patch(`${base(w)}/leads/${l.id}`, { custom: { vip: null } }).expect(200);
    expect(cleared.body.data.custom).toEqual({ renewal: '2026-05-01T00:00:00.000Z' });
  });

  it('removes stored values when a custom field is deleted', async () => {
    const w = await workspaceFor(t);
    await w.post(`${base(w)}/custom-fields`, { key: 'plan', label: 'Plan' }).expect(201);
    const l = await addLead(w, { custom: { plan: 'pro' } });
    await w.del(`${base(w)}/custom-fields/plan`).expect(200);
    expect((await w.get(`${base(w)}/leads/${l.id}`)).body.data.lead.custom).toEqual({});
  });
});

describe('tenant isolation and permissions', () => {
  it('never exposes or changes another workspace\'s leads, tags, lists, segments or imports', async () => {
    const a = await workspaceFor(t, 'Alpha');
    const b = await workspaceFor(t, 'Beta');
    const lead = await addLead(a, { email: 'secret@alpha.com', tags: ['alpha-tag'] });
    const list = (await a.post(`${base(a)}/lists`, { name: 'Alpha list' }).expect(201)).body.data;
    const seg = (await a.post(`${base(a)}/segments`, { name: 'Alpha seg', filter: { type: 'rule', field: 'company', operator: 'is_not_empty' } }).expect(201)).body.data;
    const imp = (await a.post(`${base(a)}/imports`, { filename: 'a.csv', totalRows: 1 }).expect(201)).body.data;

    // B uses B's own workspace id: A's ids simply do not exist there.
    expect((await b.get(`${base(b)}/leads/${lead.id}`)).status).toBe(404);
    expect((await b.patch(`${base(b)}/leads/${lead.id}`, { firstName: 'Hacked' })).status).toBe(404);
    expect((await b.del(`${base(b)}/leads/${lead.id}`)).status).toBe(404);
    expect((await b.put(`${base(b)}/leads/${lead.id}/tags`, { tags: ['x'] })).status).toBe(404);
    expect((await b.get(`${base(b)}/lists/${list.id}`)).status).toBe(404);
    expect((await b.patch(`${base(b)}/lists/${list.id}`, { name: 'x' })).status).toBe(404);
    expect((await b.del(`${base(b)}/segments/${seg.id}`)).status).toBe(404);
    expect((await b.get(`${base(b)}/imports/${imp.id}`)).status).toBe(404);
    expect((await b.post(`${base(b)}/imports/${imp.id}/batches`, { batchIndex: 0, rows: [{ email: 'x@y.com' }] })).status).toBe(404);
    expect((await b.get(`${base(b)}/leads?listId=${list.id}`)).body.data).toEqual([]);
    expect((await b.get(`${base(b)}/leads?segmentId=${seg.id}`)).status).toBe(404);
    // B cannot reach A's workspace routes at all.
    expect((await b.get(`${base(a)}/leads`)).status).toBe(404);
    expect((await b.post(`${base(a)}/leads`, { email: 'evil@x.com' })).status).toBe(404);
    // Bulk with A's lead id inside B's workspace affects nothing.
    const bulk = await b.post(`${base(b)}/leads/bulk`, { selection: { ids: [lead.id] }, action: { type: 'delete' } }).expect(200);
    expect(bulk.body.data.affected).toBe(0);
    // Tags and lists in B's workspace never include A's.
    expect((await b.get(`${base(b)}/tags`)).body.data).toEqual([]);
    // B's own lead cannot be put into A's list: the list does not exist in B's workspace.
    await addLead(b, { email: 'own@beta.com' });
    expect((await b.post(`${base(b)}/leads/bulk`, { selection: { all: true }, action: { type: 'add_to_list', listId: list.id } })).status).toBe(404);
    expect(await t.prisma.listLead.count()).toBe(0);
    expect((await a.get(`${base(a)}/leads/${lead.id}`)).status).toBe(200); // still intact
    expect((await t.prisma.lead.findUnique({ where: { id: lead.id } }))?.deletedAt).toBeNull();
  });

  it('enforces the role matrix: viewers read, members write, only admins export or define fields', async () => {
    const owner = await workspaceFor(t);
    const viewer = await memberOf(t, owner, 'viewer');
    const member = await memberOf(t, owner, 'member');
    const admin = await memberOf(t, owner, 'admin');
    const lead = await addLead(owner);
    await viewer.get(`${base(viewer)}/leads`).expect(200);
    await viewer.get(`${base(viewer)}/leads/${lead.id}`).expect(200);
    await viewer.post(`${base(viewer)}/leads`, { email: 'v@x.com' }).expect(403);
    await viewer.patch(`${base(viewer)}/leads/${lead.id}`, { firstName: 'V' }).expect(403);
    await viewer.post(`${base(viewer)}/leads/bulk`, { selection: { ids: [lead.id] }, action: { type: 'delete' } }).expect(403);
    await viewer.post(`${base(viewer)}/imports`, { filename: 'x.csv', totalRows: 1 }).expect(403);
    await member.post(`${base(member)}/leads`, { email: 'm@x.com' }).expect(201);
    await member.get(`${base(member)}/leads/export`).expect(403);
    await member.post(`${base(member)}/custom-fields`, { key: 'k', label: 'K' }).expect(403);
    await admin.get(`${base(admin)}/leads/export`).expect(200);
    await admin.post(`${base(admin)}/custom-fields`, { key: 'k', label: 'K' }).expect(201);
  });
});

describe('listing, search and keyset pagination', () => {
  it('pages through every lead exactly once in each sort order, with a total on the first page only', async () => {
    const w = await workspaceFor(t);
    for (let i = 0; i < 25; i++) await addLead(w, { email: `p${String(i).padStart(2, '0')}@example.com`, firstName: `F${i % 5}`, lastName: `L${25 - i}`, company: i % 3 === 0 ? null : `Co${i % 4}` });
    for (const sort of ['createdAt', 'email', 'name', 'company', 'lastActivity']) for (const dir of ['asc', 'desc']) {
      const seen: string[] = [];
      let cursor: string | undefined;
      let pages = 0;
      do {
        const r = await w.get(`${base(w)}/leads?limit=10&sort=${sort}&dir=${dir}${cursor ? `&cursor=${cursor}` : ''}&total=1`).expect(200);
        if (pages === 0) expect(r.body.meta.total).toBe(25); else expect(r.body.meta.total).toBeUndefined();
        seen.push(...ids(r)); cursor = r.body.meta.nextCursor ?? undefined; pages++;
      } while (cursor);
      expect(pages).toBe(3);
      expect(new Set(seen).size).toBe(25);
    }
    const asc = ids(await w.get(`${base(w)}/leads?limit=200&sort=email&dir=asc`));
    const emails = (await t.prisma.lead.findMany({ where: { id: { in: asc } } })).reduce<Record<string, string>>((m, l) => ({ ...m, [l.id]: l.email }), {});
    expect(asc.map((i) => emails[i])).toEqual([...asc.map((i) => emails[i]!)].sort());
  });

  it('rejects tampered cursors and unknown sorts, and caps the page size', async () => {
    const w = await workspaceFor(t);
    await addLead(w);
    await w.get(`${base(w)}/leads?cursor=garbage`).expect(400);
    await w.get(`${base(w)}/leads?cursor=${Buffer.from(JSON.stringify({ v: "x'; DROP TABLE leads;--", id: 'nope' })).toString('base64url')}`).expect(400);
    await w.get(`${base(w)}/leads?sort=passwordHash`).expect(400);
    await w.get(`${base(w)}/leads?limit=1000`).expect(400);
    expect(await t.prisma.lead.count()).toBe(1);
  });

  it('searches names, emails and companies, and combines search with filters, lists and segments', async () => {
    const w = await workspaceFor(t);
    const ada = await addLead(w, { email: 'ada@acme.com', firstName: 'Ada', lastName: 'Lovelace', company: 'Acme', status: 'interested', tags: ['vip'] });
    await addLead(w, { email: 'bob@acme.com', firstName: 'Bob', company: 'Acme' });
    await addLead(w, { email: 'cy@globex.io', firstName: 'Cy', company: 'Globex', tags: ['vip'] });
    expect(ids(await w.get(`${base(w)}/leads?q=lovelace`))).toEqual([ada.id]);
    expect(ids(await w.get(`${base(w)}/leads?q=ada acme`))).toEqual([ada.id]);
    expect((await w.get(`${base(w)}/leads?q=%25`)).body.data).toHaveLength(0); // % is literal
    const f = encodeURIComponent(JSON.stringify({ type: 'group', op: 'AND', children: [{ type: 'rule', field: 'tags', operator: 'contains', value: 'vip' }, { type: 'rule', field: 'company', operator: 'equals', value: 'acme' }] }));
    expect(ids(await w.get(`${base(w)}/leads?filter=${f}`))).toEqual([ada.id]);
    await w.get(`${base(w)}/leads?filter=${encodeURIComponent('{"type":"rule","field":"passwordHash","operator":"equals","value":"x"}')}`).expect(400);
    await w.get(`${base(w)}/leads?filter=not-json`).expect(400);

    const seg = (await w.post(`${base(w)}/segments`, { name: 'Interested', filter: { type: 'rule', field: 'status', operator: 'equals', value: 'interested' } }).expect(201)).body.data;
    expect(ids(await w.get(`${base(w)}/leads?segmentId=${seg.id}`))).toEqual([ada.id]);
    expect((await w.get(`${base(w)}/segments`)).body.data[0]).toMatchObject({ name: 'Interested', count: 1 });
    await w.post(`${base(w)}/segments`, { name: 'Bad', filter: { type: 'rule', field: 'nope', operator: 'equals', value: 1 } }).expect(400);
    await w.post(`${base(w)}/segments`, { name: 'Interested', filter: null }).expect(409);
  });
});

describe('bulk actions', () => {
  it('tags, sets status, assigns lists and deletes by ids and by "everything matching"', async () => {
    const w = await workspaceFor(t);
    const a = await addLead(w, { company: 'Acme' }); const b = await addLead(w, { company: 'Acme' }); const c = await addLead(w, { company: 'Other' });
    const list = (await w.post(`${base(w)}/lists`, { name: 'Q4' }).expect(201)).body.data;
    expect((await w.post(`${base(w)}/leads/bulk`, { selection: { ids: [a.id, b.id] }, action: { type: 'add_tags', tags: ['hot', 'Hot', 'q4'] } }).expect(200)).body.data.affected).toBe(2);
    expect((await w.get(`${base(w)}/tags`)).body.data.map((x: { name: string; count: number }) => [x.name.toLowerCase(), x.count]).sort()).toEqual([['hot', 2], ['q4', 2]]);
    const acme = { selection: { all: true, filter: { type: 'rule', field: 'company', operator: 'equals', value: 'acme' } } };
    expect((await w.post(`${base(w)}/leads/bulk`, { ...acme, action: { type: 'set_status', status: 'contacted' } })).body.data.affected).toBe(2);
    expect((await w.post(`${base(w)}/leads/bulk`, { ...acme, action: { type: 'add_to_list', listId: list.id } })).body.data.affected).toBe(2);
    expect(ids(await w.get(`${base(w)}/leads?listId=${list.id}`)).sort()).toEqual([a.id, b.id].sort());
    expect((await w.get(`${base(w)}/leads/${c.id}`)).body.data.lead.status).toBe('new');
    await w.post(`${base(w)}/leads/bulk`, { selection: { ids: [a.id] }, action: { type: 'remove_tags', tags: ['HOT'] } }).expect(200);
    expect((await w.get(`${base(w)}/leads/${a.id}`)).body.data.lead.tags).toEqual(['q4']);
    expect((await w.get(`${base(w)}/leads/${a.id}`)).body.data.activity.map((x: { type: string }) => x.type)).toContain('status_changed');
    expect((await w.post(`${base(w)}/leads/bulk`, { ...acme, action: { type: 'delete' } })).body.data.affected).toBe(2);
    expect((await w.get(`${base(w)}/leads?total=1`)).body.meta.total).toBe(1);
    await w.post(`${base(w)}/leads/bulk`, { selection: { ids: [c.id] }, action: { type: 'assign_owner', ownerId: '00000000-0000-4000-8000-000000000000' } }).expect(400);
    await w.post(`${base(w)}/leads/bulk`, { selection: { ids: [c.id] }, action: { type: 'set_status', status: 'bogus' } }).expect(400);
  });
});

describe('duplicates and merge', () => {
  it('finds probable duplicates and merges them without losing data', async () => {
    const w = await workspaceFor(t);
    const a = await addLead(w, { email: 'a@acme.com', firstName: 'Sam', lastName: 'Lee', company: 'Acme', tags: ['one'] });
    const b = await addLead(w, { email: 'sam.lee@gmail.com', firstName: 'Sam', lastName: 'Lee', company: 'Acme', phone: '+1 555 0100', jobTitle: 'CEO', tags: ['two'] });
    await addLead(w, { email: 'other@acme.com', firstName: 'Other', lastName: 'Person', company: 'Acme' });
    await w.post(`${base(w)}/leads/${b.id}/notes`, { body: 'note on duplicate' }).expect(201);
    const groups = (await w.get(`${base(w)}/leads/duplicates`).expect(200)).body.data;
    expect(groups).toHaveLength(1);
    expect(groups[0].reason).toBe('name');
    expect(groups[0].leads.map((l: { id: string }) => l.id).sort()).toEqual([a.id, b.id].sort());

    const merged = (await w.post(`${base(w)}/leads/merge`, { primaryId: a.id, duplicateIds: [b.id] }).expect(200)).body.data;
    expect(merged).toMatchObject({ id: a.id, phone: '+1 555 0100', jobTitle: 'CEO', firstName: 'Sam' });
    expect(merged.tags.sort()).toEqual(['one', 'two']);
    await w.get(`${base(w)}/leads/${b.id}`).expect(404);
    expect((await w.get(`${base(w)}/leads/${a.id}`)).body.data.notes.map((n: { body: string }) => n.body)).toEqual(['note on duplicate']);
    await w.post(`${base(w)}/leads/merge`, { primaryId: a.id, duplicateIds: [a.id] }).expect(400);
  });
});

describe('CSV import', () => {
  const importAll = async (w: W, rows: Record<string, string>[], opts: object = {}) => {
    const imp = (await w.post(`${base(w)}/imports`, { filename: 'leads.csv', totalRows: rows.length, ...opts }).expect(201)).body.data;
    let last = imp;
    for (let i = 0, b = 0; i < rows.length; i += 500, b++) last = (await w.post(`${base(w)}/imports/${imp.id}/batches`, { batchIndex: b, rows: rows.slice(i, i + 500) }).expect(200)).body.data;
    return (await w.post(`${base(w)}/imports/${imp.id}/complete`, {}).expect(200)).body.data as typeof last;
  };

  it('creates leads, reports bad rows with row numbers, and merges repeats within the file', async () => {
    const w = await workspaceFor(t);
    await w.post(`${base(w)}/custom-fields`, { key: 'seats', label: 'Seats', type: 'number' }).expect(201);
    const list = (await w.post(`${base(w)}/lists`, { name: 'Imported' }).expect(201)).body.data;
    const r = await importAll(w, [
      { email: 'ADA@example.com', firstName: 'Ada', company: 'Acme', status: 'Not interested', tags: 'vip; saas', 'custom.seats': '12' },
      { email: 'not-an-email', firstName: 'Bad' },
      { email: 'bob@example.com', firstName: 'Bob', status: 'who knows' },
      { email: 'ada@example.com', firstName: 'Ignored', jobTitle: 'CTO' },
      { email: 'cy@example.com', 'custom.seats': 'lots' },
      { email: 'dee@example.com', firstName: '=HYPERLINK("http://evil")' },
    ], { listId: list.id, tags: ['import-2026'] });
    expect(r).toMatchObject({ status: 'completed', processed: 6, created: 2, invalid: 3, skipped: 1 });
    expect(r.errors.map((e: { row: number }) => e.row).sort()).toEqual([3, 4, 5, 6].sort());
    expect(r.errors.find((e: { row: number }) => e.row === 5)).toMatchObject({ message: expect.stringContaining('Repeats row 2') });

    const ada = (await t.prisma.lead.findFirstOrThrow({ where: { email: 'ada@example.com' } }));
    expect(ada).toMatchObject({ firstName: 'Ada', jobTitle: 'CTO', status: 'not_interested', source: 'import' });
    expect(ada.customFields).toEqual({ seats: 12 });
    const adaDto = (await w.get(`${base(w)}/leads/${ada.id}`)).body.data;
    expect(adaDto.lead.tags.sort()).toEqual(['import-2026', 'saas', 'vip']);
    expect(adaDto.lists.map((l: { name: string }) => l.name)).toEqual(['Imported']);
    expect(adaDto.activity.map((a: { type: string }) => a.type)).toContain('imported');
    expect(await t.prisma.lead.count({ where: { email: 'dee@example.com' } })).toBe(1); // stored as given; the export guards it
  });

  it('never silently overwrites existing data: skip, fill empty (default) and overwrite are distinct', async () => {
    const w = await workspaceFor(t);
    await addLead(w, { email: 'x@example.com', firstName: 'Keep', company: null, jobTitle: 'Original' });
    const file = [{ email: 'x@example.com', firstName: 'Changed', company: 'NewCo', jobTitle: 'New' }];
    const fill = await importAll(w, file);
    expect(fill).toMatchObject({ created: 0, updated: 1 });
    expect(await t.prisma.lead.findFirstOrThrow({ where: { email: 'x@example.com' } })).toMatchObject({ firstName: 'Keep', company: 'NewCo', jobTitle: 'Original' });
    const skip = await importAll(w, [{ email: 'x@example.com', company: 'Skipped' }], { duplicates: 'skip' });
    expect(skip).toMatchObject({ updated: 0, skipped: 1 });
    expect((await t.prisma.lead.findFirstOrThrow({ where: { email: 'x@example.com' } })).company).toBe('NewCo');
    const over = await importAll(w, file, { duplicates: 'overwrite' });
    expect(over.updated).toBe(1);
    expect(await t.prisma.lead.findFirstOrThrow({ where: { email: 'x@example.com' } })).toMatchObject({ firstName: 'Changed', jobTitle: 'New' });
  });

  it('replaying a batch changes nothing, and batches must arrive in order', async () => {
    const w = await workspaceFor(t);
    const imp = (await w.post(`${base(w)}/imports`, { filename: 'x.csv', totalRows: 3 }).expect(201)).body.data;
    const batch = (i: number, n: string) => ({ batchIndex: i, rows: [{ email: `${n}@example.com` }] });
    await w.post(`${base(w)}/imports/${imp.id}/batches`, batch(0, 'a')).expect(200);
    await w.post(`${base(w)}/imports/${imp.id}/batches`, batch(0, 'a')).expect(200);
    await w.post(`${base(w)}/imports/${imp.id}/batches`, batch(2, 'c')).expect(400);
    await w.post(`${base(w)}/imports/${imp.id}/batches`, batch(1, 'b')).expect(200);
    expect(await t.prisma.lead.count()).toBe(2);
    const row = await t.prisma.leadImport.findUniqueOrThrow({ where: { id: imp.id } });
    expect(row).toMatchObject({ processed: 2, created: 2, lastBatch: 1 });
    await w.post(`${base(w)}/imports/${imp.id}/batches`, { batchIndex: 2, rows: [{ email: 'c@example.com' }, { email: 'd@example.com' }] }).expect(400); // more than declared
    await w.post(`${base(w)}/imports/${imp.id}/complete`, {}).expect(200);
    await w.post(`${base(w)}/imports/${imp.id}/batches`, batch(2, 'c')).expect(400); // finished
  });

  it('handles a few thousand rows in batches', async () => {
    const w = await workspaceFor(t);
    const rows = Array.from({ length: 2300 }, (_, i) => ({ email: `bulk${i}@example.com`, firstName: `N${i}`, company: `Co${i % 40}` }));
    const r = await importAll(w, rows);
    expect(r).toMatchObject({ processed: 2300, created: 2300, invalid: 0 });
    expect((await w.get(`${base(w)}/leads?total=1&limit=1`)).body.meta.total).toBe(2300);
  }, 60_000);
});

describe('CSV export', () => {
  it('exports everything matching, escapes values, neutralizes formulas, and is audited', async () => {
    const w = await workspaceFor(t);
    await w.post(`${base(w)}/custom-fields`, { key: 'plan', label: 'Plan' }).expect(201);
    await addLead(w, { email: 'a@example.com', firstName: '=SUM(A1)', lastName: 'Quote"d', company: 'Comma, Inc', tags: ['x', 'y'], custom: { plan: '@pro' } });
    await addLead(w, { email: 'b@example.com', firstName: 'Plain', company: 'Other' });
    const res = await w.get(`${base(w)}/leads/export?filter=${encodeURIComponent(JSON.stringify({ type: 'rule', field: 'company', operator: 'contains', value: 'inc' }))}`).expect(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="leads-/);
    const lines = res.text.replace(/^﻿/, '').trim().split('\r\n');
    expect(lines[0]).toBe('email,firstName,lastName,company,jobTitle,phone,website,linkedinUrl,country,location,industry,companySize,status,source,createdAt,tags,custom.plan');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("'=SUM(A1)");
    expect(lines[1]).toContain('"Quote""d"');
    expect(lines[1]).toContain('"Comma, Inc"');
    expect(lines[1]).toContain('x; y');
    expect(lines[1]).toContain("'@pro");
    expect((await t.prisma.auditLog.findFirst({ where: { action: 'leads.export' } }))?.metadata).toEqual({ rows: 1 });
  });

  it('streams more than one batch without dropping or repeating rows', async () => {
    const w = await workspaceFor(t);
    await t.prisma.$executeRawUnsafe(`INSERT INTO leads (id, workspace_id, email, updated_at, created_at) SELECT gen_random_uuid(), '${w.ws}', 'g' || i || '@example.com', now(), now() - (i || ' seconds')::interval FROM generate_series(1, 2500) i`);
    const res = await w.get(`${base(w)}/leads/export`).expect(200);
    const rows = res.text.replace(/^﻿/, '').trim().split('\r\n').slice(1);
    expect(rows).toHaveLength(2500);
    expect(new Set(rows.map((r) => r.split(',')[0])).size).toBe(2500);
  }, 60_000);
});

describe('lists', () => {
  it('creates, renames and deletes lists with unique names and counts', async () => {
    const w = await workspaceFor(t);
    const l = await addLead(w);
    const list = (await w.post(`${base(w)}/lists`, { name: 'Prospects' }).expect(201)).body.data;
    await w.post(`${base(w)}/lists`, { name: 'Prospects' }).expect(409);
    await w.post(`${base(w)}/leads/bulk`, { selection: { ids: [l.id] }, action: { type: 'add_to_list', listId: list.id } }).expect(200);
    expect((await w.get(`${base(w)}/lists`)).body.data[0]).toMatchObject({ name: 'Prospects', count: 1 });
    await w.patch(`${base(w)}/lists/${list.id}`, { name: 'Renamed' }).expect(200);
    await w.del(`${base(w)}/lists/${list.id}`).expect(200);
    expect((await w.get(`${base(w)}/lists`)).body.data).toEqual([]);
    expect((await w.get(`${base(w)}/leads/${l.id}`)).status).toBe(200); // deleting a list never deletes leads
  });
});
