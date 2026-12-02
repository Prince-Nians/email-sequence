'use client';

import type { LeadDto, MailboxDto } from '@niansmail/shared';
import { displayName, SAMPLE_LEAD } from '@niansmail/shared';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Label, Select } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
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
  /** Addresses that need no confirmation: you, the sending mailbox and teammates. They are offered as suggestions; any address can be typed. */
  toOptions: { value: string; label: string }[];
  needsConfirm: boolean;
  confirmed: boolean;
  setConfirmed: (v: boolean) => void;
  /** Why the address cannot be used yet, or '' when it can. */
  recipientReason: string;
  leadId: string;
  setLeadId: (v: string) => void;
  busy: string | null;
  results: Record<string, TestResult>;
  emails: { id: string; label: string }[];
  sendAll: () => void;
  workspaceId: string;
}

/**
 * Which mailbox this campaign sends from. Left empty, tests use the first connected mailbox. `onConnect` opens the connect
 * dialog on this screen, so another mailbox can be added without leaving the campaign; it is left out for people who may not
 * connect mailboxes, and when the workspace already has the most it allows.
 */
export function MailboxPicker({ mailboxes, mailboxId, onChange, sender, onConnect }: {
  mailboxes: MailboxDto[] | undefined; mailboxId: string | null; onChange: (id: string | null) => void; sender: MailboxDto | undefined; onConnect?: () => void;
}) {
  if (!mailboxes) return <p className="text-sm text-ink-3">Checking your mailboxes…</p>;
  if (mailboxes.length === 0) {
    return onConnect
      ? <div className="flex flex-wrap items-center gap-3"><p className="text-sm text-ink-2">No mailbox is connected yet.</p><Button type="button" size="sm" onClick={onConnect}>Connect a mailbox</Button></div>
      : <p className="text-sm text-ink-2">No mailbox is connected yet. Ask an admin or member to connect one on the <Link href="/channels/mailboxes" className="font-medium text-brand-700 hover:underline">Mailboxes</Link> page.</p>;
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
      {onConnect && (
        <Button type="button" variant="secondary" size="sm" className="mt-3" onClick={onConnect}><Plus className="size-4" aria-hidden />Connect another mailbox</Button>
      )}
    </div>
  );
}

/** Send every email step of the sequence as a real test message, to yourself, through the chosen mailbox. */
export function TestPanel({ t }: { t: TestSetup }) {
  const { data: leads } = useRemote<LeadDto[]>(`test-leads:${t.workspaceId}`, () => api<LeadDto[]>(`/workspaces/${t.workspaceId}/leads?limit=20&sort=createdAt&dir=desc`));
  const disabled = t.blockedReason !== '' || t.recipientReason !== '' || t.busy !== null || t.emails.length === 0;
  return (
    <div className="grid gap-3 rounded-lg border border-line bg-canvas p-4">
      <div>
        <p className="font-medium">Send a test</p>
        <p className="text-sm text-ink-2">Sends each email in the sequence now, as real messages, to the address below. Waits, conditions and tracking are skipped, and each email is marked as a test.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="test-to">Send to</Label>
          <Input id="test-to" type="email" list="test-to-options" value={t.to} onChange={(e) => t.setTo(e.target.value)} placeholder="name@example.com" autoComplete="off" autoCapitalize="none" spellCheck={false} />
          <datalist id="test-to-options">{t.toOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</datalist>
        </div>
        <div>
          <Label htmlFor="test-lead">Fill in details from</Label>
          <Select id="test-lead" value={t.leadId} onChange={(e) => t.setLeadId(e.target.value)}>
            <option value="">A sample lead ({SAMPLE_LEAD.firstName} {SAMPLE_LEAD.lastName})</option>
            {leads?.map((l) => <option key={l.id} value={l.id}>{displayName(l)}</option>)}
          </Select>
        </div>
      </div>
      {t.needsConfirm && (
        <label className="flex items-start gap-2 text-sm text-ink-2">
          <input type="checkbox" checked={t.confirmed} onChange={(e) => t.setConfirmed(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-brand-600)]" />
          <span>This address is mine, or the person agreed to get this test.</span>
        </label>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" disabled={disabled} onClick={t.sendAll}>
          {t.busy ? 'Sending…' : t.emails.length === 0 ? 'No email steps yet' : `Send ${t.emails.length === 1 ? 'the email' : `all ${t.emails.length} emails`} as a test`}
        </Button>
        {t.blockedReason ? <span className="text-sm text-ink-2">{t.blockedReason}</span>
          : t.recipientReason ? <span className="text-sm text-ink-2">{t.recipientReason}</span>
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
