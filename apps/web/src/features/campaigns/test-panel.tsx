'use client';

import type { LeadDto, MailboxDto } from '@niansmail/shared';
import { displayName, SAMPLE_LEAD } from '@niansmail/shared';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Label, Select } from '@/components/ui/field';
import { useRemote } from '@/features/leads/hooks';
import type { TestResult } from '@/features/sequence/builder';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';

export interface TestSetup {
  /** Empty when a test can be sent; otherwise the reason it cannot. */
  blockedReason: string;
  sender: MailboxDto | undefined;
  to: string;
  setTo: (v: string) => void;
  toOptions: { value: string; label: string }[];
  leadId: string;
  setLeadId: (v: string) => void;
  busy: string | null;
  results: Record<string, TestResult>;
  emails: { id: string; label: string }[];
  sendAll: () => void;
  workspaceId: string;
}

/** Which mailbox this campaign sends from. Left empty, tests use the first connected mailbox. */
export function MailboxPicker({ mailboxes, mailboxId, onChange, sender }: { mailboxes: MailboxDto[] | undefined; mailboxId: string | null; onChange: (id: string | null) => void; sender: MailboxDto | undefined }) {
  if (!mailboxes) return <p className="text-sm text-ink-3">Checking your mailboxes…</p>;
  if (mailboxes.length === 0) {
    return <p className="text-sm text-ink-2">No mailbox is connected yet. <Link href="/mailboxes" className="font-medium text-brand-700 hover:underline">Connect one</Link> to send.</p>;
  }
  const label: Record<MailboxDto['status'], string> = { connected: 'connected', error: 'needs attention', paused: 'paused' };
  return (
    <div className="max-w-md">
      <Label htmlFor="campaign-mailbox">Send from</Label>
      <Select id="campaign-mailbox" value={mailboxId ?? ''} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">Not chosen yet{sender ? ` (tests use ${sender.email})` : ''}</option>
        {mailboxes.map((m) => <option key={m.id} value={m.id}>{m.email} ({label[m.status]})</option>)}
      </Select>
      <p className="mt-1.5 text-xs text-ink-3">The mailbox this campaign sends from. Several mailboxes sharing one campaign arrive with sending in milestone M6.</p>
    </div>
  );
}

/** Send every email step of the sequence as a real test message, to yourself, through the chosen mailbox. */
export function TestPanel({ t }: { t: TestSetup }) {
  const { data: leads } = useRemote<LeadDto[]>(`test-leads:${t.workspaceId}`, () => api<LeadDto[]>(`/workspaces/${t.workspaceId}/leads?limit=20&sort=createdAt&dir=desc`));
  const disabled = t.blockedReason !== '' || t.busy !== null || t.emails.length === 0;
  return (
    <div className="grid gap-3 rounded-lg border border-line bg-canvas p-4">
      <div>
        <p className="font-medium">Send a test</p>
        <p className="text-sm text-ink-2">Sends each email in the sequence now, as real messages, to the address below. Waits, conditions and tracking are skipped, and each email is marked as a test.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="test-to">Send to</Label>
          <Select id="test-to" value={t.to} onChange={(e) => t.setTo(e.target.value)}>
            {t.toOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        </div>
        <div>
          <Label htmlFor="test-lead">Fill in details from</Label>
          <Select id="test-lead" value={t.leadId} onChange={(e) => t.setLeadId(e.target.value)}>
            <option value="">A sample lead ({SAMPLE_LEAD.firstName} {SAMPLE_LEAD.lastName})</option>
            {leads?.map((l) => <option key={l.id} value={l.id}>{displayName(l)}</option>)}
          </Select>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" disabled={disabled} onClick={t.sendAll}>
          {t.busy ? 'Sending…' : t.emails.length === 0 ? 'No email steps yet' : `Send ${t.emails.length === 1 ? 'the email' : `all ${t.emails.length} emails`} as a test`}
        </Button>
        {t.blockedReason ? <span className="text-sm text-ink-2">{t.blockedReason}</span>
          : t.sender && <span className="text-xs text-ink-3">Through {t.sender.email}</span>}
      </div>
      {t.emails.some((e) => t.results[e.id]) && (
        <ul className="grid gap-1.5 text-sm" aria-live="polite">
          {t.emails.filter((e) => t.results[e.id]).map((e) => (
            <li key={e.id} className={cn('rounded-md px-2.5 py-1.5', t.results[e.id]!.ok ? 'bg-ok-bg text-ok' : 'bg-danger-bg text-danger')}><span className="font-medium">{e.label}:</span> {t.results[e.id]!.text}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
