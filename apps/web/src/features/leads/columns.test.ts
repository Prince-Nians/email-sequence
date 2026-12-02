import { describe, expect, it } from 'vitest';
import type { LeadDto } from '@niansmail/shared';
import { allColumns, BASE_COLUMNS, customColumns, isWebAddress, NOT_COLUMNS, readHidden, safeHref, visibleColumns, type ColumnCtx, type CustomDef } from './columns';

const lead = (over: Partial<LeadDto> = {}): LeadDto => ({
  id: 'l1', email: 'dana@acme.example', firstName: 'Dana', lastName: 'Lee', company: 'Acme', jobTitle: 'CMO', phone: '+91 98765 43210', website: 'https://acme.example',
  linkedinUrl: 'http://www.linkedin.com/in/dana', country: 'India', location: 'Mumbai', industry: 'dairy', companySize: '140', status: 'contacted', source: 'Book 3.xlsx',
  ownerId: 'u1', custom: { seats: 12, plan: 'pro', trial: true, renews: '2026-12-31', empty: '' }, tags: ['a', 'b'], lists: [], lastActivityAt: '2026-12-01T10:00:00Z',
  createdAt: '2026-11-27T10:00:00Z', updatedAt: '2026-11-28T10:00:00Z', ...over,
});
const ctx: ColumnCtx = { members: [{ userId: 'u1', name: 'Priya Test', email: 'p@example.com' }] };
const DEFS: CustomDef[] = [{ key: 'seats', label: 'Seats', type: 'number' }, { key: 'plan', label: 'Plan', type: 'text' }, { key: 'trial', label: 'Trial', type: 'boolean' }, { key: 'renews', label: 'Renews', type: 'date' }, { key: 'empty', label: 'Empty', type: 'text' }];
const cell = (id: string, l = lead()) => allColumns(DEFS).find((c) => c.id === id)!.text(l, ctx);

describe('the leads table shows every field', () => {
  it('has a column for every lead field except the bookkeeping ones, so a new field cannot be left out unnoticed', () => {
    const covered = new Set([...allColumns([]).flatMap((c) => c.fields), ...NOT_COLUMNS]);
    const missing = (Object.keys(lead()) as (keyof LeadDto)[]).filter((k) => !covered.has(k));
    expect(missing).toEqual([]);
  });

  it('reads each field out of the lead', () => {
    const expected: Record<string, string> = {
      name: 'Dana Lee', email: 'dana@acme.example', company: 'Acme', jobTitle: 'CMO', phone: '+91 98765 43210', website: 'https://acme.example',
      linkedinUrl: 'http://www.linkedin.com/in/dana', country: 'India', location: 'Mumbai', industry: 'dairy', companySize: '140', status: 'Contacted', source: 'Book 3.xlsx',
      owner: 'Priya Test', tags: 'a, b', lastActivity: '1 Dec 2026', createdAt: '27 Nov 2026',
    };
    for (const [id, text] of Object.entries(expected)) expect(cell(id), id).toBe(text);
  });

  it('shows an empty cell for a field the lead does not have, and falls back to the email for a lead with no name', () => {
    const bare = lead({ firstName: null, lastName: null, company: null, phone: null, ownerId: null, lastActivityAt: null, tags: [] });
    expect(cell('name', bare)).toBe('dana@acme.example');
    for (const id of ['company', 'phone', 'owner', 'lastActivity', 'tags']) expect(cell(id, bare), id).toBe('');
    expect(cell('owner', lead({ ownerId: 'someone-who-left' }))).toBe('');
  });

  it('adds a column per custom field, in the order they were defined, formatted by type', () => {
    expect(customColumns(DEFS).map((c) => c.label)).toEqual(['Seats', 'Plan', 'Trial', 'Renews', 'Empty']);
    expect(cell('custom.seats')).toBe('12');
    expect(cell('custom.plan')).toBe('pro');
    expect(cell('custom.trial')).toBe('Yes');
    expect(cell('custom.trial', lead({ custom: { trial: false } }))).toBe('No');
    expect(cell('custom.renews')).toBe('31 Dec 2026');
    expect(cell('custom.empty')).toBe('');
    expect(cell('custom.seats', lead({ custom: {} }))).toBe('');
    expect(allColumns(DEFS).slice(-2).map((c) => c.id)).toEqual(['lastActivity', 'createdAt']); // dates come after the custom fields
  });

  it('lets only the columns the API can sort by be sorted', () => {
    expect(allColumns(DEFS).filter((c) => c.sort).map((c) => [c.id, c.sort])).toEqual([['name', 'name'], ['email', 'email'], ['company', 'company'], ['lastActivity', 'lastActivity'], ['createdAt', 'createdAt']]);
    expect(new Set(BASE_COLUMNS.map((c) => c.id)).size).toBe(BASE_COLUMNS.length);
  });
});

describe('links', () => {
  it('links ordinary web addresses, adding https:// when there is none', () => {
    expect(safeHref('https://acme.example')).toBe('https://acme.example/');
    expect(safeHref('http://www.linkedin.com/in/dana')).toBe('http://www.linkedin.com/in/dana');
    expect(safeHref('acme.example/about')).toBe('https://acme.example/about');
    expect(safeHref('  www.acme.example  ')).toBe('https://www.acme.example/');
  });
  it('never links anything that is not an ordinary web address (typed values can be javascript: or data:)', () => {
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>1</script>', 'vbscript:x', 'file:///etc/passwd', 'mailto:a@b.co', '//evil.example', 'localhost:3000', '', '   ', null, undefined, 'https://', 'http://exa mple.com']) {
      expect(safeHref(bad), String(bad)).toBeNull();
    }
  });
});

describe('custom values that are web addresses', () => {
  it('are linked only when they are plain http(s) addresses', () => {
    expect(isWebAddress('http://www.linkedin.com/company/acme')).toBe(true);
    expect(isWebAddress('https://acme.example/x?y=1')).toBe(true);
    for (const no of ['pro', '12', 'acme.example', 'javascript:alert(1)', 'https://', 'https://a b.co', 'see https://acme.example', '']) expect(isWebAddress(no), no).toBe(false);
  });
});

describe('hiding columns', () => {
  const cols = allColumns(DEFS);
  it('shows everything until something is hidden, and never hides the name', () => {
    expect(visibleColumns(cols, new Set()).length).toBe(cols.length);
    expect(visibleColumns(cols, new Set(['phone', 'name'])).map((c) => c.id)).not.toContain('phone');
    expect(visibleColumns(cols, new Set(['phone', 'name'])).map((c) => c.id)).toContain('name');
  });
  it('reads the saved choice safely, whatever is in storage', () => {
    expect([...readHidden('["phone","industry"]')]).toEqual(['phone', 'industry']);
    expect([...readHidden('["name","phone"]')]).toEqual(['phone']);
    for (const bad of [null, '', 'not json', '{"a":1}', '"phone"', '[1,2,{"x":1}]']) expect([...readHidden(bad)]).toEqual([]);
  });
});
