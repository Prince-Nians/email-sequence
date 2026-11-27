import { describe, expect, it } from 'vitest';
import { inferFieldType, keyFromHeader, mapRow, suggestMapping } from './csv-mapping';

describe('CSV column mapping', () => {
  it('recognizes common header names, custom fields, and maps each target once', () => {
    const m = suggestMapping(['Email Address', 'First Name', 'Last Name', 'Company Name', 'Title', 'Phone Number', 'LinkedIn Profile', 'Plan', 'Lead Source', 'Notes', 'Work Email'], [{ key: 'plan', label: 'Plan' }]);
    expect(m).toMatchObject({ 'Email Address': 'email', 'First Name': 'firstName', 'Last Name': 'lastName', 'Company Name': 'company', Title: 'jobTitle', 'Phone Number': 'phone', 'LinkedIn Profile': 'linkedinUrl', Plan: 'custom.plan', 'Lead Source': 'source', Notes: 'ignore', 'Work Email': 'ignore' });
  });
  it('omits empty cells and ignored columns', () => {
    expect(mapRow({ A: ' ada@x.com ', B: '', C: 'skip me', D: 'Acme' }, { A: 'email', B: 'firstName', C: 'ignore', D: 'company' })).toEqual({ email: 'ada@x.com', company: 'Acme' });
  });
  it('builds valid custom field keys from messy headers', () => {
    expect(keyFromHeader('Annual Revenue ($)')).toBe('annual_revenue');
    expect(keyFromHeader('123 count')).toBe('count');
    expect(keyFromHeader('***')).toBe('field');
    expect(keyFromHeader('x'.repeat(80))).toHaveLength(40);
  });
  it('infers a field type only when every filled cell fits', () => {
    expect(inferFieldType(['12', '40', '', '3.5', '-2'])).toBe('number');
    expect(inferFieldType(['TRUE', 'false'])).toBe('boolean');
    expect(inferFieldType(['12', 'many'])).toBe('text');
    expect(inferFieldType(['01234', '90210'])).toBe('text'); // leading zero: ZIP codes and ids keep their digits
    expect(inferFieldType(['1234567890123456'])).toBe('text'); // too long to be exact as a number
    expect(inferFieldType(['', ' '])).toBe('text');
    expect(inferFieldType(['1,000'])).toBe('text');
  });
});
