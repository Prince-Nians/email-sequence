import { describe, expect, it } from 'vitest';
import { ALL_NAV } from './nav';
import { cn } from './cn';

describe('navigation', () => {
  it('has unique hrefs and every module names a milestone', () => {
    const hrefs = ALL_NAV.map((n) => n.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    expect(ALL_NAV.every((n) => n.milestone.length > 0 && n.summary.length > 0)).toBe(true);
  });
  it('cn merges conflicting tailwind classes', () => {
    expect(cn('px-2', 'px-4')).toBe('px-4');
  });
});
