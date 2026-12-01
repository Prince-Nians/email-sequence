import { describe, expect, it } from 'vitest';
import { MAX_MAILBOXES_PER_WORKSPACE } from '@niansmail/shared';
import { canConnectAnother, checkRows, relativeTime } from './format';

const now = new Date('2026-12-01T12:00:00Z');
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();

describe('relativeTime', () => {
  it('speaks in the largest sensible unit', () => {
    expect(relativeTime(null, now)).toBe('Never');
    expect(relativeTime(ago(10_000), now)).toBe('Just now');
    expect(relativeTime(ago(60_000), now)).toBe('1 minute ago');
    expect(relativeTime(ago(5 * 60_000), now)).toBe('5 minutes ago');
    expect(relativeTime(ago(60 * 60_000), now)).toBe('1 hour ago');
    expect(relativeTime(ago(3 * 3_600_000), now)).toBe('3 hours ago');
    expect(relativeTime(ago(24 * 3_600_000), now)).toBe('1 day ago');
    expect(relativeTime(ago(9 * 86_400_000), now)).toBe('9 days ago');
  });

  it('shows a date once it is older than a month, and survives a bad value', () => {
    expect(relativeTime(ago(90 * 86_400_000), now)).toMatch(/2026/);
    expect(relativeTime('not a date', now)).toBe('Unknown');
  });
});

describe('checkRows', () => {
  it('labels the two checks in plain words and keeps each result', () => {
    const rows = checkRows({ smtp: { ok: true }, imap: { ok: false, message: 'No.', detail: 'x' } });
    expect(rows.map((r) => r.label)).toEqual(['Sending (SMTP)', 'Reading replies (IMAP)']);
    expect(rows[1]).toMatchObject({ ok: false, message: 'No.', detail: 'x' });
  });
});

describe('canConnectAnother', () => {
  it('is offered to people who can connect mailboxes, once the list has loaded, until the workspace is full', () => {
    expect(canConnectAnother(true, 0)).toBe(true);
    expect(canConnectAnother(true, 1)).toBe(true);
    expect(canConnectAnother(true, MAX_MAILBOXES_PER_WORKSPACE - 1)).toBe(true);
    expect(canConnectAnother(true, MAX_MAILBOXES_PER_WORKSPACE)).toBe(false);
    expect(canConnectAnother(true, undefined)).toBe(false);
    expect(canConnectAnother(false, 1)).toBe(false);
  });
});
