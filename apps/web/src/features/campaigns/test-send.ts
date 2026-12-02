import type { MailboxDto, SendTestResult } from '@niansmail/shared';
import type { Step } from '@/features/sequence/model';
import type { TestResult } from '@/features/sequence/builder';

/** Every email step in the order a lead would meet them: the main sequence, with each if/else's yes branch then no branch inline. */
export function emailStepsInOrder(steps: Step[]): Step[] {
  const out: Step[] = [];
  for (const s of steps) {
    if (s.type === 'email') out.push(s);
    out.push(...emailStepsInOrder(s.yes ?? []), ...emailStepsInOrder(s.no ?? []));
  }
  return out;
}

/** The mailbox a test goes through: the one chosen for the campaign, otherwise the first that is connected. */
export function senderFor(mailboxes: MailboxDto[] | undefined, mailboxId: string | null): MailboxDto | undefined {
  return mailboxes?.find((m) => m.id === mailboxId) ?? mailboxes?.find((m) => m.status === 'connected');
}

/** Why a test cannot be sent, or '' when it can. */
export function testBlockReason(mailboxes: MailboxDto[] | undefined, sender: MailboxDto | undefined): string {
  if (!mailboxes) return 'Checking your mailboxes…';
  if (mailboxes.length === 0) return 'Connect a mailbox first (Channels in the menu), then you can send a test.';
  if (!sender) return 'No mailbox is working right now. Open Channels to see why.';
  if (sender.status === 'paused') return `${sender.email} is paused. Resume it under Channels to send a test.`;
  return '';
}

/** Turns the server's answer (or its refusal) into one line for the screen. */
export function describeTestResult(r: SendTestResult): TestResult {
  if (r.ok) return { ok: true, text: `Sent "${r.subject}" to ${r.to}. Check that inbox.` };
  return { ok: false, text: [r.message ?? 'The test email could not be sent.', r.detail ? `The server said: ${r.detail}` : ''].filter(Boolean).join(' ') };
}

/** A plain look at whether something could be an email address. The server applies the full rules; this only keeps the button off for an obviously unfinished box. */
export const looksLikeEmail = (v: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

/** Test emails to the person's own address, the sending mailbox or a teammate need no confirmation; any other address does. */
export function needsConfirmation(to: string, safe: string[]): boolean {
  const t = to.trim().toLowerCase();
  return !safe.some((s) => s.toLowerCase() === t);
}

/** Why the test cannot go to this address yet, or '' when it can. */
export function recipientBlock(to: string, safe: string[], confirmed: boolean): string {
  if (!to.trim()) return 'Enter the email address to send the test to.';
  if (!looksLikeEmail(to)) return 'That does not look like an email address yet.';
  if (needsConfirmation(to, safe) && !confirmed) return 'Tick the box to confirm this address is yours or the person agreed.';
  return '';
}
