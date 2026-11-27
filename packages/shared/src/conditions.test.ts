import { describe, expect, it } from 'vitest';
import { evaluate, parseCondition, type Condition } from './conditions';
import { can } from './permissions';

const lead = {
  email: 'Ada@Example.com',
  title: 'CTO',
  tags: ['vip', 'saas'],
  employees: 120,
  custom: { plan: 'pro' },
  phone: '',
};
const rule = (field: string, operator: any, value?: unknown): Condition => ({
  type: 'rule',
  field,
  operator,
  value,
});

describe('condition evaluator', () => {
  it('equals is case-insensitive', () => expect(evaluate(rule('email', 'equals', 'ada@example.com'), lead)).toBe(true));
  it('contains works on arrays and strings', () => {
    expect(evaluate(rule('tags', 'contains', 'VIP'), lead)).toBe(true);
    expect(evaluate(rule('title', 'contains', 'ct'), lead)).toBe(true);
    expect(evaluate(rule('tags', 'not_contains', 'x'), lead)).toBe(true);
  });
  it('numeric and empty operators', () => {
    expect(evaluate(rule('employees', 'gt', 100), lead)).toBe(true);
    expect(evaluate(rule('employees', 'lt', 100), lead)).toBe(false);
    expect(evaluate(rule('phone', 'is_empty'), lead)).toBe(true);
    expect(evaluate(rule('missing', 'is_not_empty'), lead)).toBe(false);
  });
  it('nested paths and in/not_in', () => {
    expect(evaluate(rule('custom.plan', 'in', ['pro', 'team']), lead)).toBe(true);
    expect(evaluate(rule('custom.plan', 'not_in', ['free']), lead)).toBe(true);
  });
  it('groups AND/OR/NOT', () => {
    const c: Condition = {
      type: 'group',
      op: 'AND',
      children: [
        rule('title', 'starts_with', 'c'),
        { type: 'group', op: 'NOT', children: [rule('tags', 'contains', 'churned')] },
        { type: 'group', op: 'OR', children: [rule('employees', 'lt', 5), rule('employees', 'gt', 100)] },
      ],
    };
    expect(evaluate(c, lead)).toBe(true);
  });
});

describe('condition validation', () => {
  it('rejects excessive depth', () => {
    let c: any = rule('a', 'equals', 1);
    for (let i = 0; i < 6; i++) c = { type: 'group', op: 'AND', children: [c] };
    expect(() => parseCondition(c)).toThrow(/nesting/);
  });
  it('rejects unknown fields when whitelist given, allows custom.*', () => {
    expect(() => parseCondition(rule('hacker', 'equals', 1), new Set(['email']))).toThrow(/Unknown field/);
    expect(() => parseCondition(rule('custom.x', 'equals', 1), new Set(['email']))).not.toThrow();
  });
  it('NOT needs exactly one child', () => {
    expect(() => parseCondition({ type: 'group', op: 'NOT', children: [] })).toThrow();
  });
});

describe('permissions', () => {
  it('matrix', () => {
    expect(can('viewer', 'lead:write')).toBe(false);
    expect(can('member', 'lead:write')).toBe(true);
    expect(can('admin', 'billing:manage')).toBe(false);
    expect(can('owner', 'billing:manage')).toBe(true);
  });
});
