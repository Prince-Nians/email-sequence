import { ArrowRight, Check, Flame, Mail, Send, Users } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { HeroArt } from '@/components/brand/hero-art';
import { buttonStyles } from '@/components/ui/button';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ProgressRing } from '@/components/ui/progress-ring';
import type { MailboxDto } from '@niansmail/shared';
import { Badge } from '@/components/ui/badge';
import { getMe, serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Home' };

/**
 * Only figures that have a real data source are live (leads, since M3). Mailboxes, campaigns, sends and replies
 * stay at zero until their milestones land (M4-M8). No placeholder charts.
 */
const STEPS = [
  { icon: Mail, title: 'Connect a mailbox', text: 'Link Gmail, Outlook or any SMTP and IMAP account so you can send.', href: '/channels/mailboxes', cta: 'Connect', done: false },
  { icon: Users, title: 'Import your leads', text: 'Upload a CSV and match its columns to lead fields.', href: '/leads', cta: 'Import', done: false },
  { icon: Send, title: 'Build a sequence', text: 'Write the emails, add waits and if/else steps.', href: '/campaigns/new', cta: 'Build', done: false },
  { icon: Flame, title: 'Launch your campaign', text: 'Check your settings, then start or schedule it.', href: '/campaigns', cta: 'Review', done: false },
];

const stats = (leads: number) => [
  { label: 'Leads', value: leads.toLocaleString('en-US'), basis: '' },
  { label: 'Active campaigns', value: '0', basis: '' },
  { label: 'Emails sent', value: '0', basis: 'Provider-confirmed' },
  { label: 'Replies', value: '0', basis: 'Tracked' },
];

const stagger = (i: number) => ({ ['--i' as string]: i });

export default async function DashboardPage() {
  const me = await getMe();
  const ws = me?.workspaces.find((w) => w.id === me.activeWorkspaceId) ?? me?.workspaces[0];
  const leadCount = ws ? (await serverApi<{ total: number }>(`/workspaces/${ws.id}/leads/count`))?.total ?? 0 : 0;
  const mailboxes = ws ? (await serverApi<MailboxDto[]>(`/workspaces/${ws.id}/mailboxes`)) ?? [] : [];
  const ready = mailboxes.filter((m) => m.status === 'connected').length;
  const steps = STEPS.map((s) => {
    if (s.href === '/leads') return { ...s, done: leadCount > 0, cta: leadCount > 0 ? 'View' : s.cta, text: leadCount > 0 ? `${leadCount.toLocaleString('en-US')} ${leadCount === 1 ? 'lead' : 'leads'} in this workspace.` : s.text };
    if (s.href === '/channels/mailboxes') {
      const text = mailboxes.length === 0 ? s.text : ready > 0 ? `${ready} ${ready === 1 ? 'mailbox' : 'mailboxes'} ready to send.` : 'No mailbox can send right now. Open Channels to see why.';
      return { ...s, done: ready > 0, cta: mailboxes.length > 0 ? 'View' : s.cta, text };
    }
    return s;
  });
  const done = steps.filter((s) => s.done).length;
  return (
    <>
      <section className="hero-glow relative mb-6 overflow-hidden rounded-xl p-7 text-white shadow-lift sm:p-9">
        <div aria-hidden className="hero-grid absolute inset-0" />
        <div className="relative flex items-center justify-between gap-8">
          <div className="max-w-lg">
            <h1 className="rise font-display t-h3" style={stagger(0)}>
              Hello, ready to<br />reach the inbox?
            </h1>
            <p className="rise mt-3 max-w-md text-white/80" style={stagger(1)}>Connect a mailbox, import your leads and build your first sequence. Every lead moves through it on their own schedule.</p>
            <div className="rise mt-6 flex flex-wrap gap-3" style={stagger(2)}>
              <Link href="/channels/mailboxes" className={buttonStyles({ variant: 'secondary', size: 'lg' })}>Connect a mailbox<ArrowRight className="size-4" aria-hidden /></Link>
              <Link href="/campaigns/new" className="inline-flex h-11 items-center rounded-md border border-white/30 px-5 text-base font-medium text-white transition-colors hover:bg-white/10 active:scale-[0.97]">Build a sequence</Link>
            </div>
          </div>
          <HeroArt />
        </div>
      </section>

      <Card className="rise mb-6" style={stagger(3)}>
        <CardHeader>
          <div>
            <CardTitle>Set up your workspace</CardTitle>
            <p className="mt-0.5 text-sm text-ink-2">Four steps from an empty workspace to a running campaign.</p>
          </div>
          <ProgressRing value={done} max={steps.length} label="Setup progress" />
        </CardHeader>
        <ul>
          {steps.map(({ icon: Icon, title, text, href, cta, done: d }) => (
            <li key={title} className="group flex items-center gap-4 border-t border-line px-5 py-3.5 transition-colors hover:bg-canvas">
              <span className={`grid size-9 shrink-0 place-items-center rounded-lg transition-transform duration-200 group-hover:scale-105 ${d ? 'bg-ok-bg text-ok' : 'bg-brand-50 text-brand-700'}`}>
                {d ? <Check className="size-4" aria-hidden /> : <Icon className="size-4" aria-hidden />}
              </span>
              <span className="min-w-0 flex-1"><span className="block font-medium">{title}</span><span className="block text-sm text-ink-2">{text}</span></span>
              <Link href={href} className={buttonStyles({ variant: 'secondary', size: 'sm' })}>{cta}<ArrowRight className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden /></Link>
            </li>
          ))}
        </ul>
      </Card>

      <h2 className="rise mb-3 text-base font-semibold" style={stagger(4)}>Workspace stats</h2>
      <Card className="rise grid grid-cols-2 divide-line max-lg:[&>*:nth-child(n+3)]:border-t lg:grid-cols-4 lg:divide-x" style={stagger(5)}>
        {stats(leadCount).map((s) => (
          <div key={s.label} className="border-line p-5">
            <p className="text-sm text-ink-2">{s.label}</p>
            <p className="mt-1 font-display text-[48px] leading-none tracking-[-0.02em] tabular-nums">{s.value}</p>
            <p className="mt-2 h-4 text-xs text-ink-3">{s.basis}</p>
          </div>
        ))}
      </Card>

      <div className="rise mt-6 grid gap-4 lg:grid-cols-2" style={stagger(6)}>
        <Card>
          <CardHeader><CardTitle>Mailboxes</CardTitle></CardHeader>
          {mailboxes.length === 0
            ? <EmptyState icon={Mail} title="No mailboxes connected" description="Connection status, daily usage and bounce rate for each mailbox will show here." action={<Link href="/channels/mailboxes" className={buttonStyles({ variant: 'secondary', size: 'sm' })}>Connect a mailbox</Link>} />
            : (
              <ul>
                {mailboxes.map((m) => (
                  <li key={m.id} className="flex items-center gap-3 border-t border-line px-5 py-3">
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{m.email}</span><span className="block text-xs text-ink-3">{m.dailyLimit} a day</span></span>
                    <Badge tone={m.status === 'connected' ? 'ok' : m.status === 'paused' ? 'neutral' : 'danger'}>{m.status === 'connected' ? 'Connected' : m.status === 'paused' ? 'Paused' : 'Needs attention'}</Badge>
                  </li>
                ))}
              </ul>
            )}
        </Card>
        <Card>
          <CardHeader><CardTitle>Recent activity</CardTitle></CardHeader>
          <EmptyState icon={Send} title="Nothing has happened yet" description="Sends, replies and bounces will be listed here as they happen." />
        </Card>
      </div>
    </>
  );
}
