import { describe, expect, it } from 'vitest';
import { LEADS_PAGE_SIZE, leadsQuery } from './leads-source';

describe('leadsQuery', () => {
  it('asks for the newest leads first, with a count on the first page only', () => {
    const first = new URLSearchParams(leadsQuery({}));
    expect(first.get('sort')).toBe('createdAt');
    expect(first.get('dir')).toBe('desc');
    expect(first.get('limit')).toBe(String(LEADS_PAGE_SIZE));
    expect(first.get('total')).toBe('1');
    expect(first.has('cursor')).toBe(false);

    const next = new URLSearchParams(leadsQuery({ cursor: 'abc' }));
    expect(next.get('cursor')).toBe('abc');
    expect(next.has('total')).toBe(false);
  });

  it('adds the search words, trimmed, and leaves them out when blank', () => {
    expect(new URLSearchParams(leadsQuery({ q: '  acme  ' })).get('q')).toBe('acme');
    expect(new URLSearchParams(leadsQuery({ q: '   ' })).has('q')).toBe(false);
  });

  it('encodes what is typed so it cannot add other parameters', () => {
    const p = new URLSearchParams(leadsQuery({ q: 'a&limit=100000&cursor=x' }));
    expect(p.get('q')).toBe('a&limit=100000&cursor=x');
    expect(p.get('limit')).toBe(String(LEADS_PAGE_SIZE));
    expect(p.has('cursor')).toBe(false);
  });
});
