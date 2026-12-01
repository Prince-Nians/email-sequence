import { describe, expect, it } from 'vitest';
import { ALL_NAV } from './nav';
import { cn } from './cn';

describe('navigation', () => {
  it('has unique hrefs and every module names a milestone', () => {
    const hrefs = ALL_NAV.map((n) => n.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    expect(ALL_NAV.every((n) => n.milestone.length > 0 && n.summary.length > 0)).toBe(true);
  });
  it('has one Channels entry for mailboxes, WhatsApp and SMS, and no separate Mailboxes entry', () => {
    const channels = ALL_NAV.filter((n) => n.href === '/channels');
    expect(channels).toHaveLength(1);
    expect(channels[0]!.label).toBe('Channels');
    expect(ALL_NAV.some((n) => n.href === '/mailboxes' || n.label === 'Mailboxes')).toBe(false);
    expect(ALL_NAV.find((n) => n.href === '/integrations')!.summary).not.toMatch(/whatsapp|sms/i);
  });
  it('cn merges conflicting tailwind classes', () => {
    expect(cn('px-2', 'px-4')).toBe('px-4');
  });
});
