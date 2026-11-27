import { describe, expect, it } from 'vitest';
import { describeActivity } from './format';

describe('describeActivity', () => {
  it('words field updates in plain language', () => {
    expect(describeActivity({ type: 'updated', data: { fields: ['jobTitle', 'custom.annual_revenue', 'owner'] } })).toBe('Updated job title, annual revenue, owner');
    expect(describeActivity({ type: 'updated', data: null })).toBe('Updated details');
  });
  it('describes status changes and tag edits', () => {
    expect(describeActivity({ type: 'status_changed', data: { from: 'new', to: 'interested' } })).toBe('Status changed from New to Interested');
    expect(describeActivity({ type: 'tags_changed', data: { added: ['vip'], removed: ['old'] } })).toBe('Added tags: vip. Removed tags: old');
  });
});
