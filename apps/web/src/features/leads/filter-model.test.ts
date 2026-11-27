import { describe, expect, it } from 'vitest';
import { countRules, describe as describeFilter, emptyGroup, fromCondition, toCondition, uid, type UiGroup } from './filter-model';

const rule = (field: string, operator: string, value: unknown = '') => ({ id: uid(), type: 'rule' as const, field, operator: operator as never, value });

describe('filter model', () => {
  it('drops unfinished rules and empty groups so typing never produces an invalid query', () => {
    const root: UiGroup = { ...emptyGroup(), id: 'root', children: [rule('company', 'contains', ''), { ...emptyGroup(), children: [rule('email', 'equals', '')] }] };
    expect(toCondition(root)).toBeNull();
    root.children.push(rule('company', 'contains', 'acme'), rule('phone', 'is_empty'), rule('tags', 'in', []));
    expect(toCondition(root)).toEqual({ type: 'group', op: 'AND', children: [{ type: 'rule', field: 'company', operator: 'contains', value: 'acme' }, { type: 'rule', field: 'phone', operator: 'is_empty' }] });
  });

  it('maps all / any / none of to AND / OR / NOT(OR) and back without loss', () => {
    const none: UiGroup = { ...emptyGroup(), id: 'root', mode: 'none', children: [rule('status', 'equals', 'bounced'), rule('tags', 'contains', 'vip')] };
    const cond = toCondition(none)!;
    expect(cond).toEqual({ type: 'group', op: 'NOT', children: [{ type: 'group', op: 'OR', children: [{ type: 'rule', field: 'status', operator: 'equals', value: 'bounced' }, { type: 'rule', field: 'tags', operator: 'contains', value: 'vip' }] }] });
    const back = fromCondition(cond);
    expect(back.mode).toBe('none');
    expect(back.children).toHaveLength(2);
    expect(toCondition(back)).toEqual(cond);
  });

  it('round-trips nested groups', () => {
    const c = { type: 'group', op: 'AND', children: [{ type: 'rule', field: 'country', operator: 'equals', value: 'IN' }, { type: 'group', op: 'OR', children: [{ type: 'rule', field: 'tags', operator: 'contains', value: 'a' }, { type: 'rule', field: 'tags', operator: 'contains', value: 'b' }] }] } as const;
    expect(toCondition(fromCondition(c as never))).toEqual(c);
    expect(countRules(c as never)).toBe(3);
  });

  it('describes filters in plain language', () => {
    expect(describeFilter(null)).toBe('Everyone');
    expect(describeFilter({ type: 'group', op: 'AND', children: [{ type: 'rule', field: 'company', operator: 'contains', value: 'acme' }, { type: 'rule', field: 'phone', operator: 'is_empty' }] })).toBe('Company contains acme and Phone is empty');
  });

  it('words operators to fit the field and uses custom field labels', () => {
    const custom = [{ key: 'seats', label: 'Seats', type: 'number' as const }];
    expect(describeFilter({ type: 'rule', field: 'custom.seats', operator: 'gt', value: 20 }, custom)).toBe('Seats is above 20');
    expect(describeFilter({ type: 'rule', field: 'createdAt', operator: 'lt', value: '2026-01-01' })).toBe('Created is before 2026-01-01');
    expect(describeFilter({ type: 'rule', field: 'tags', operator: 'contains', value: 'vip' })).toBe('Tags includes vip');
    expect(describeFilter({ type: 'rule', field: 'status', operator: 'not_equals', value: 'bounced' })).toBe('Status is not bounced');
  });
});
