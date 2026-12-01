import { MAX_MAILBOXES_PER_WORKSPACE } from '@niansmail/shared';

/** "5 minutes ago", "3 hours ago", "2 days ago". Older than a month falls back to the date. */
export function relativeTime(iso: string | null, now: Date = new Date()): string {
  if (!iso) return 'Never';
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return 'Unknown';
  const seconds = Math.round((now.getTime() - then.getTime()) / 1000);
  if (seconds < 45) return 'Just now';
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'} ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return unit(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (hours < 24) return unit(hours, 'hour');
  const days = Math.round(hours / 24);
  if (days < 31) return unit(days, 'day');
  return then.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

/** Turns the server's per-protocol check into the two lines shown to the person. */
export function checkRows(result: { smtp: { ok: boolean; message?: string; detail?: string }; imap: { ok: boolean; message?: string; detail?: string } }) {
  return [
    { key: 'smtp', label: 'Sending (SMTP)', ...result.smtp },
    { key: 'imap', label: 'Reading replies (IMAP)', ...result.imap },
  ];
}

/**
 * Whether to offer "Connect another mailbox" next to a mailbox choice: only to people who may connect mailboxes, only once the
 * list has loaded (never guessing while it is still loading), and not once the workspace is at its limit.
 */
export function canConnectAnother(canManage: boolean, count: number | undefined): boolean {
  return canManage && count !== undefined && count < MAX_MAILBOXES_PER_WORKSPACE;
}
