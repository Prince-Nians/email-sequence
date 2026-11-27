import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, workspaceFor, type TestApp } from '../../test/harness';

/** Opt-in (PERF=1): 100k leads, the queries a real user hits. Prints timings; asserts a generous ceiling. */
const run = process.env.PERF === '1' ? describe : describe.skip;
let t: TestApp;
let w: Awaited<ReturnType<typeof workspaceFor>>;
beforeAll(async () => {
  t = await createTestApp();
  await t.reset();
  w = await workspaceFor(t);
  await t.prisma.$executeRawUnsafe(`
    INSERT INTO leads (id, workspace_id, email, first_name, last_name, company, job_title, country, status, custom_fields, updated_at, created_at)
    SELECT gen_random_uuid(), '${w.ws}', 'user' || i || '@' || (ARRAY['acme','globex','initech','hooli','umbrella'])[1 + i % 5] || '.com',
      (ARRAY['Ada','Bob','Cy','Dee','Eve','Fay'])[1 + i % 6], 'Last' || (i % 977), 'Company ' || (i % 2000), (ARRAY['CTO','VP Sales','Founder','Engineer'])[1 + i % 4],
      (ARRAY['IN','US','GB','DE'])[1 + i % 4], (ARRAY['new','contacted','replied','interested'])[1 + i % 4]::"LeadStatus", jsonb_build_object('seats', i % 500),
      now(), now() - (i || ' seconds')::interval
    FROM generate_series(1, 100000) i`);
  await t.prisma.$executeRawUnsafe(`INSERT INTO tags (id, workspace_id, name) VALUES (gen_random_uuid(), '${w.ws}', 'vip')`);
  await t.prisma.$executeRawUnsafe(`INSERT INTO lead_tags (lead_id, tag_id) SELECT l.id, (SELECT id FROM tags WHERE workspace_id = '${w.ws}' AND name = 'vip') FROM leads l WHERE l.workspace_id = '${w.ws}' AND random() < 0.05`);
  await t.prisma.$executeRawUnsafe(`INSERT INTO custom_field_defs (id, workspace_id, key, label, type) VALUES (gen_random_uuid(), '${w.ws}', 'seats', 'Seats', 'number')`);
  await t.prisma.$executeRawUnsafe('ANALYZE');
}, 120_000);
afterAll(async () => { await t.app.close(); });

const f = (c: object) => encodeURIComponent(JSON.stringify(c));
run('lead queries at 100,000 leads', () => {
  const cases: [string, () => string][] = [
    ['first page, newest first, with total', () => 'limit=50&total=1'],
    ['search "globex" (contains)', () => 'limit=50&q=globex&total=1'],
    ['search a name "last 123"', () => 'limit=50&q=last123&total=1'],
    ['filter company contains "company 19"', () => `limit=50&total=1&filter=${f({ type: 'rule', field: 'company', operator: 'contains', value: 'company 19' })}`],
    ['filter tag = vip', () => `limit=50&total=1&filter=${f({ type: 'rule', field: 'tags', operator: 'contains', value: 'vip' })}`],
    ['filter status + country + custom number', () => `limit=50&total=1&filter=${f({ type: 'group', op: 'AND', children: [{ type: 'rule', field: 'status', operator: 'equals', value: 'interested' }, { type: 'rule', field: 'country', operator: 'in', value: ['IN', 'US'] }, { type: 'rule', field: 'custom.seats', operator: 'gt', value: 400 }] })}`],
    ['sort by name', () => 'limit=50&sort=name&dir=asc&total=1'],
  ];
  for (const [name, qs] of cases) {
    it(name, async () => {
      await w.get(`/api/v1/workspaces/${w.ws}/leads?${qs()}`).expect(200); // warm
      const times: number[] = [];
      for (let i = 0; i < 5; i++) { const s = performance.now(); const r = await w.get(`/api/v1/workspaces/${w.ws}/leads?${qs()}`).expect(200); times.push(performance.now() - s); if (i === 0) console.log(`  [${name}] total=${r.body.meta.total}`); }
      times.sort((a, b) => a - b);
      console.log(`  ${name}: median ${times[2]!.toFixed(0)} ms, worst ${times[4]!.toFixed(0)} ms`);
      expect(times[2]).toBeLessThan(500);
    }, 60_000);
  }
  it('deep keyset page (cursor 80,000 rows in)', async () => {
    let cursor: string | undefined;
    const s0 = performance.now();
    const first = await w.get(`/api/v1/workspaces/${w.ws}/leads?limit=200&sort=createdAt`).expect(200);
    cursor = first.body.meta.nextCursor;
    for (let i = 0; i < 399 && cursor; i++) cursor = (await w.get(`/api/v1/workspaces/${w.ws}/leads?limit=200&cursor=${cursor}`).expect(200)).body.meta.nextCursor;
    const walk = performance.now() - s0;
    const s = performance.now();
    await w.get(`/api/v1/workspaces/${w.ws}/leads?limit=50&cursor=${cursor}`).expect(200);
    const deep = performance.now() - s;
    console.log(`  deep page after 80k rows: ${deep.toFixed(0)} ms (walking 400 pages took ${(walk / 1000).toFixed(1)} s)`);
    expect(deep).toBeLessThan(500);
  }, 180_000);
  it('bulk tag 20,000 leads by filter', async () => {
    const s = performance.now();
    const r = await w.post(`/api/v1/workspaces/${w.ws}/leads/bulk`, { selection: { all: true, filter: { type: 'rule', field: 'status', operator: 'equals', value: 'new' } }, action: { type: 'add_tags', tags: ['bulk-test'] } }).expect(200);
    console.log(`  bulk add tag to ${r.body.data.affected} leads: ${(performance.now() - s).toFixed(0)} ms`);
    expect(r.body.data.affected).toBe(25000);
  }, 60_000);
});
