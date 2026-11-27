import { describe, expect, it } from 'vitest';
import { evaluate, type Condition } from './conditions';
import { bulkActionSchema, createLeadSchema, importBatchSchema, importOptionsSchema, leadToRecord, type LeadDto } from './leads';

const lead: LeadDto = {
  id: '1', email: 'ada@example.com', firstName: 'Ada', lastName: null, company: 'Acme', jobTitle: 'CTO', phone: null, website: null, linkedinUrl: null,
  country: 'IN', location: null, industry: null, companySize: null, status: 'new', source: null, ownerId: null,
  custom: { seats: 12, signup: '2026-03-01T00:00:00Z', vip: true, plan: 'pro' }, tags: ['VIP', 'saas'], lists: ['L1'],
  lastActivityAt: null, createdAt: '2026-01-10T00:00:00Z', updatedAt: '2026-01-10T00:00:00Z',
};
const rule = (field: string, operator: any, value?: unknown): Condition => ({ type: 'rule', field, operator, value });
const types = { 'custom.seats': 'number', 'custom.signup': 'date', 'custom.vip': 'boolean', createdAt: 'date', lastActivityAt: 'date' } as const;
const run = (c: Condition) => evaluate(c, leadToRecord(lead), { fieldTypes: types as never });

describe('typed evaluation', () => {
  it('compares numbers numerically even when the filter value is a string', () => {
    expect(run(rule('custom.seats', 'equals', '12'))).toBe(true);
    expect(run(rule('custom.seats', 'gt', '5'))).toBe(true);
    expect(run(rule('custom.seats', 'lt', '5'))).toBe(false);
    expect(run(rule('custom.seats', 'in', ['3', '12']))).toBe(true);
  });
  it('compares dates, treats missing dates as not matching gt/lt, and empty correctly', () => {
    expect(run(rule('createdAt', 'gt', '2026-01-01'))).toBe(true);
    expect(run(rule('createdAt', 'lt', '2026-01-01'))).toBe(false);
    expect(run(rule('lastActivityAt', 'gt', '2020-01-01'))).toBe(false);
    expect(run(rule('lastActivityAt', 'is_empty'))).toBe(true);
    expect(run(rule('custom.signup', 'lt', '2026-04-01'))).toBe(true);
  });
  it('handles booleans and tag lists (any-of semantics for in)', () => {
    expect(run(rule('custom.vip', 'equals', 'true'))).toBe(true);
    expect(run(rule('tags', 'in', ['vip', 'nope']))).toBe(true);
    expect(run(rule('tags', 'not_in', ['vip']))).toBe(false);
    expect(run(rule('tags', 'is_empty'))).toBe(false);
    expect(run(rule('lists', 'contains', 'L1'))).toBe(true);
  });
  it('keeps plain text matching case-insensitive and null-safe', () => {
    expect(run(rule('company', 'equals', 'ACME'))).toBe(true);
    expect(run(rule('lastName', 'not_equals', 'Lovelace'))).toBe(true);
    expect(run(rule('lastName', 'not_contains', 'x'))).toBe(true);
    expect(run({ type: 'group', op: 'NOT', children: [rule('lastName', 'equals', 'Lovelace')] })).toBe(true);
  });
});

describe('lead schemas', () => {
  it('normalizes blanks to null and rejects control characters', () => {
    const r = createLeadSchema.parse({ email: ' Ada@Example.com ', firstName: '  Ada ', company: '' });
    expect(r).toMatchObject({ email: 'ada@example.com', firstName: 'Ada', company: null, status: 'new' });
    expect(createLeadSchema.safeParse({ email: 'a@b.co', firstName: 'A\nB' }).success).toBe(false);
  });
  it('limits bulk selections and import batches', () => {
    expect(bulkActionSchema.safeParse({ selection: { ids: [] }, action: { type: 'delete' } }).success).toBe(false);
    expect(bulkActionSchema.safeParse({ selection: { all: true }, action: { type: 'set_status', status: 'bogus' } }).success).toBe(false);
    expect(importBatchSchema.safeParse({ batchIndex: 0, rows: Array.from({ length: 501 }, () => ({ email: 'a@b.co' })) }).success).toBe(false);
    expect(importOptionsSchema.parse({ filename: 'x.csv', totalRows: 10 }).duplicates).toBe('fill_empty');
    expect(importOptionsSchema.safeParse({ filename: 'x.csv', totalRows: 100_001 }).success).toBe(false);
  });
});
