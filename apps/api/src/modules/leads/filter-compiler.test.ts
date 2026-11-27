import { Prisma } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { evaluate, leadToRecord, type Condition, type FieldType, type LeadDto } from '@niansmail/shared';
import { createTestApp, type TestApp } from '../../test/harness';
import { compileFilter } from './filter-compiler';
import { rowToDto } from './leads.mapper';

let t: TestApp;
let ws: string;
let otherWs: string;
let listA: string;
let dtos: LeadDto[];

const CUSTOM: Record<string, FieldType> = { seats: 'number', signup: 'date', vip: 'boolean', plan: 'text' };
const MEM_TYPES = { 'custom.seats': 'number', 'custom.signup': 'date', 'custom.vip': 'boolean', createdAt: 'date', lastActivityAt: 'date' } as const;

const d = (s: string) => new Date(s);
const LEADS: Record<string, unknown>[] = [
  { email: 'ada@acme.com', firstName: 'Ada', lastName: 'Lovelace', company: 'Acme', jobTitle: 'CTO', country: 'IN', status: 'new', source: 'import', customFields: { seats: 12, signup: '2026-03-01T00:00:00Z', vip: true, plan: 'pro' }, lastActivityAt: d('2026-02-01'), createdAt: d('2026-01-10') },
  { email: 'bob@acme.com', firstName: 'Bob', company: 'Acme', status: 'contacted', createdAt: d('2026-01-20') },
  { email: 'cy@globex.io', firstName: 'Cy', lastName: 'Young', company: 'Globex', jobTitle: 'VP Sales', country: 'US', status: 'replied', customFields: { seats: 3, plan: 'free', vip: false }, createdAt: d('2026-02-05') },
  { email: 'dee@globex.io', company: null, jobTitle: '', country: 'IN', status: 'interested', createdAt: d('2026-02-10') },
  { email: 'eve@umbrella.org', firstName: 'Eve', lastName: 'Adams', company: '100% Legit', status: 'not_interested', customFields: { seats: 150, signup: '2025-12-31T23:59:59Z', plan: 'PRO' }, createdAt: d('2026-02-15') },
  { email: 'fay_o@example.com', firstName: 'Fay', company: 'Fay_O Ltd', jobTitle: 'Founder', status: 'bounced', createdAt: d('2026-03-01') },
  { email: 'gil@initech.com', firstName: 'Gil', lastName: "O'Brien", company: 'Initech', country: 'us', status: 'unsubscribed', customFields: { seats: '7', vip: true }, createdAt: d('2026-03-05') },
  { email: 'hal@acme.com', firstName: 'Hal', lastName: '', company: 'ACME Corp', jobTitle: 'cto', status: 'do_not_contact', customFields: { signup: 'not-a-date', seats: 'abc' }, createdAt: d('2026-03-10') },
  { email: 'ivy@hooli.com', firstName: 'Ivy', lastName: 'Chen', company: 'Hooli', jobTitle: 'Head of Growth', country: 'IN', status: 'new', customFields: { seats: 0, plan: 'team', vip: false }, lastActivityAt: d('2026-03-20'), createdAt: d('2026-03-15') },
  { email: 'jo@hooli.com', firstName: 'Jo', company: 'Hooli', status: 'new', source: 'manual', createdAt: d('2026-03-16') },
];
const TAGS: Record<string, string[]> = { 'ada@acme.com': ['VIP', 'saas'], 'cy@globex.io': ['saas'], 'eve@umbrella.org': ['vip'], 'hal@acme.com': ['Churned'] };

beforeAll(async () => {
  t = await createTestApp();
  await t.reset();
  const mk = async (name: string) => (await t.prisma.workspace.create({ data: { name, slug: `${name.toLowerCase()}-${Math.random().toString(36).slice(2, 7)}` } })).id;
  ws = await mk('Parity'); otherWs = await mk('Other');
  await t.prisma.customFieldDef.createMany({ data: Object.entries(CUSTOM).map(([key, type]) => ({ workspaceId: ws, key, label: key, type })) });
  for (const l of LEADS) await t.prisma.lead.create({ data: { workspaceId: ws, ...(l as object) } as never });
  await t.prisma.lead.create({ data: { workspaceId: ws, email: 'deleted@acme.com', company: 'Acme', deletedAt: new Date() } });
  await t.prisma.lead.create({ data: { workspaceId: otherWs, email: 'ada@acme.com', company: 'Acme' } });
  const byEmail = Object.fromEntries((await t.prisma.lead.findMany({ where: { workspaceId: ws } })).map((l) => [l.email, l.id]));
  for (const [email, names] of Object.entries(TAGS)) for (const name of names) {
    const tag = await t.prisma.tag.upsert({ where: { workspaceId_name: { workspaceId: ws, name } }, update: {}, create: { workspaceId: ws, name } });
    await t.prisma.leadTag.create({ data: { leadId: byEmail[email]!, tagId: tag.id } });
  }
  const list = await t.prisma.list.create({ data: { workspaceId: ws, name: 'Priority' } });
  listA = list.id;
  for (const e of ['ada@acme.com', 'cy@globex.io', 'ivy@hooli.com']) await t.prisma.listLead.create({ data: { listId: listA, leadId: byEmail[e]! } });
  // The in-memory side is built from the same rows through the real mapper.
  const rows = await t.prisma.$queryRaw<never[]>`SELECT l.id, l.email, l.first_name AS "firstName", l.last_name AS "lastName", l.company, l.job_title AS "jobTitle", l.phone, l.website, l.linkedin_url AS "linkedinUrl", l.country, l.location, l.industry, l.company_size AS "companySize", l.status::text AS status, l.source, l.owner_id AS "ownerId", l.custom_fields AS custom, l.last_activity_at AS "lastActivityAt", l.created_at AS "createdAt", l.updated_at AS "updatedAt" FROM leads l WHERE l.workspace_id = ${ws}::uuid AND l.deleted_at IS NULL`;
  const tagRows = await t.prisma.leadTag.findMany({ where: { lead: { workspaceId: ws } }, include: { tag: true } });
  const listRows = await t.prisma.listLead.findMany({ where: { lead: { workspaceId: ws } } });
  dtos = (rows as Parameters<typeof rowToDto>[0][]).map((r) => rowToDto(r, tagRows.filter((x) => x.leadId === r.id).map((x) => x.tag.name), listRows.filter((x) => x.leadId === r.id).map((x) => x.listId)));
});
afterAll(async () => { await t.app.close(); });

const sqlIds = async (c: unknown): Promise<string[]> => {
  const frag = compileFilter(c, { customTypes: CUSTOM });
  const rows = await t.prisma.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT l.id FROM leads l WHERE l.workspace_id = ${ws}::uuid AND l.deleted_at IS NULL AND ${frag ?? Prisma.sql`TRUE`}`);
  return rows.map((r) => r.id).sort();
};
const memIds = (c: Condition) => dtos.filter((l) => evaluate(c, leadToRecord(l), { fieldTypes: MEM_TYPES as never })).map((l) => l.id).sort();
const rule = (field: string, operator: string, value?: unknown): Condition => ({ type: 'rule', field, operator, value } as Condition);

// ---- the battery: every field kind x every allowed operator x awkward values ----
const TEXT_FIELDS = ['email', 'firstName', 'lastName', 'company', 'jobTitle', 'country', 'source'];
const TEXT_VALUES = ['acme', 'ACME', 'a', 'Ada', '%', '_', '', 'o', "O'Brien", 'hooli', 'x'];
const battery: Condition[] = [];
for (const f of [...TEXT_FIELDS, 'custom.plan']) {
  for (const op of ['equals', 'not_equals', 'contains', 'not_contains', 'starts_with', 'ends_with']) for (const v of TEXT_VALUES) battery.push(rule(f, op, v));
  battery.push(rule(f, 'is_empty'), rule(f, 'is_not_empty'), rule(f, 'in', ['acme', 'HOOLI', 'ada@acme.com', 'pro']), rule(f, 'not_in', ['acme', 'in', 'us']));
}
for (const v of ['new', 'New', 'bounced', 'nope']) battery.push(rule('status', 'equals', v), rule('status', 'not_equals', v));
battery.push(rule('status', 'in', ['new', 'contacted']), rule('status', 'not_in', ['new', 'bounced', 'unsubscribed']));
for (const v of ['2026-01-01', '2026-01-15', '2026-02-10', '2026-03-10T00:00:00Z', '2030-01-01']) for (const f of ['createdAt', 'lastActivityAt', 'custom.signup']) battery.push(rule(f, 'gt', v), rule(f, 'lt', v));
for (const f of ['lastActivityAt', 'custom.signup']) battery.push(rule(f, 'is_empty'), rule(f, 'is_not_empty'));
for (const v of ['12', '3', '0', '150', '7', '5', '-1', '12.0']) battery.push(rule('custom.seats', 'equals', v), rule('custom.seats', 'not_equals', v), rule('custom.seats', 'gt', v), rule('custom.seats', 'lt', v));
battery.push(rule('custom.seats', 'in', ['3', '12', '7']), rule('custom.seats', 'not_in', ['3', '12']), rule('custom.seats', 'is_empty'), rule('custom.seats', 'is_not_empty'));
for (const v of ['true', 'false', true, false]) battery.push(rule('custom.vip', 'equals', v), rule('custom.vip', 'not_equals', v));
battery.push(rule('custom.vip', 'is_empty'), rule('custom.vip', 'is_not_empty'));
for (const v of ['VIP', 'vip', 'saas', 'Churned', 'nothing']) battery.push(rule('tags', 'contains', v), rule('tags', 'not_contains', v));
battery.push(rule('tags', 'in', ['vip', 'churned']), rule('tags', 'not_in', ['vip']), rule('tags', 'is_empty'), rule('tags', 'is_not_empty'));
battery.push(...[rule('lists', 'contains', '__LIST__'), rule('lists', 'not_contains', '__LIST__'), rule('lists', 'in', ['__LIST__']), rule('lists', 'not_in', ['__LIST__']), rule('lists', 'is_empty'), rule('lists', 'is_not_empty')]);

// seeded random trees over the leaves, with NOT and nesting
function rng(seed: number) { return () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296; }
function tree(r: () => number, leaves: Condition[], depth: number): Condition {
  if (depth === 0 || r() < 0.3) return leaves[Math.floor(r() * leaves.length)]!;
  const op = (['AND', 'OR', 'NOT'] as const)[Math.floor(r() * 3)]!;
  const n = op === 'NOT' ? 1 : 2 + Math.floor(r() * 2);
  return { type: 'group', op, children: Array.from({ length: n }, () => tree(r, leaves, depth - 1)) };
}

describe('SQL filter compiler matches the in-memory evaluator', () => {
  it('agrees on every generated leaf condition', async () => {
    const mismatches: string[] = [];
    for (const raw of battery) {
      const c = JSON.parse(JSON.stringify(raw).replace(/__LIST__/g, listA)) as Condition;
      const [a, b] = [await sqlIds(c), memIds(c)];
      if (JSON.stringify(a) !== JSON.stringify(b)) mismatches.push(`${JSON.stringify(c)} sql=${a.length} mem=${b.length}`);
    }
    expect(mismatches).toEqual([]);
    expect(battery.length).toBeGreaterThan(400);
  }, 120_000);

  it('agrees on nested AND / OR / NOT trees (null handling under NOT)', async () => {
    const r = rng(42);
    const leaves = battery.map((b) => JSON.parse(JSON.stringify(b).replace(/__LIST__/g, listA)) as Condition);
    const mismatches: string[] = [];
    for (let i = 0; i < 150; i++) {
      const c = tree(r, leaves, 3);
      const [a, b] = [await sqlIds(c), memIds(c)];
      if (JSON.stringify(a) !== JSON.stringify(b)) mismatches.push(JSON.stringify(c));
    }
    expect(mismatches).toEqual([]);
  }, 120_000);

  it('treats % and _ in the search value as literal characters', async () => {
    const percent = await sqlIds(rule('company', 'contains', '%'));
    expect(percent).toHaveLength(1);
    const underscore = await sqlIds(rule('email', 'contains', '_'));
    expect(underscore).toHaveLength(1);
  });

  it('never includes deleted leads or leads from another workspace in a result', async () => {
    const all = await sqlIds(rule('company', 'contains', 'acme'));
    const emails = (await t.prisma.lead.findMany({ where: { id: { in: all } } })).map((l) => l.email);
    expect(emails).not.toContain('deleted@acme.com');
    expect(new Set((await t.prisma.lead.findMany({ where: { id: { in: all } } })).map((l) => l.workspaceId))).toEqual(new Set([ws]));
  });
});

describe('filter validation and injection safety', () => {
  const bad = (c: unknown) => expect(() => compileFilter(c, { customTypes: CUSTOM })).toThrow(/filter is not valid|Unknown|nesting|NOT/);
  it('rejects unknown fields, unknown custom fields and operators that do not fit the field', () => {
    bad(rule('passwordHash', 'equals', 'x'));
    bad(rule('custom.nope', 'equals', 'x'));
    bad(rule('custom.Bad Key', 'equals', 'x'));
    bad(rule('company', 'gt', 'x'));
    bad(rule('status', 'contains', 'x'));
    bad(rule('tags', 'starts_with', 'x'));
    bad(rule('createdAt', 'equals', '2026-01-01'));
  });
  it('rejects malformed values, excessive size and depth', () => {
    bad(rule('createdAt', 'gt', 'yesterday'));
    bad(rule('custom.seats', 'gt', 'many'));
    bad(rule('custom.vip', 'equals', 'maybe'));
    bad(rule('lists', 'contains', 'not-a-uuid'));
    bad(rule('company', 'in', []));
    bad(rule('company', 'equals', 'x'.repeat(201)));
    let deep: Condition = rule('company', 'equals', 'a');
    for (let i = 0; i < 6; i++) deep = { type: 'group', op: 'AND', children: [deep] };
    bad(deep);
    bad({ type: 'group', op: 'NOT', children: [] });
    bad({ type: 'nonsense' });
  });
  it('treats hostile values as data', async () => {
    for (const v of ["'; DROP TABLE leads; --", "' OR '1'='1", '"; DELETE FROM leads; --', '\\', '\\\\%', '$1', '${x}']) {
      await sqlIds(rule('company', 'contains', v));
      await sqlIds(rule('email', 'equals', v));
      await sqlIds(rule('tags', 'contains', v));
    }
    expect(await t.prisma.lead.count({ where: { workspaceId: ws } })).toBe(LEADS.length + 1);
  });
  it('treats a missing filter as no filter', () => {
    expect(compileFilter(undefined, { customTypes: CUSTOM })).toBeNull();
    expect(compileFilter(null, { customTypes: CUSTOM })).toBeNull();
  });
});
