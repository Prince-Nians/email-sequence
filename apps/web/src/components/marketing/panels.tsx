import { Bell, Check, Clock, GitBranch, Mail, MessageCircle, Smartphone, Timer } from 'lucide-react';
import type { ReactNode } from 'react';
import { TONE_CLASS, type Tone } from '@/features/sequence/step-meta';
import { cn } from '@/lib/cn';

/* Illustrative product panels. Everything here is an example, not live data, and is marked as such. */

const Pill = ({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) => (
  <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold', TONE_CLASS[tone])}>{children}</span>
);
const Head = ({ title, chip }: { title: string; chip: ReactNode }) => (
  <div className="mb-4 flex items-center justify-between gap-3"><p className="text-[15px] font-semibold">{title}</p>{chip}</div>
);
const Avatar = ({ children, tone = 'brand' }: { children: ReactNode; tone?: Tone }) => (
  <span className={cn('grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold', TONE_CLASS[tone])}>{children}</span>
);

export function SequencePanel() {
  const step = (Icon: typeof Mail, tone: Tone, t: string, s: string) => (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-canvas px-3 py-2.5">
      <span className={cn('grid size-8 shrink-0 place-items-center rounded-lg', TONE_CLASS[tone])}><Icon className="size-4" /></span>
      <span className="min-w-0"><span className="block text-sm font-semibold">{t}</span><span className="block truncate text-xs text-ink-2">{s}</span></span>
    </div>
  );
  const line = <span className="mx-auto block h-3 w-px bg-line-strong" />;
  return (
    <>
      <Head title="Untitled campaign" chip={<Pill>Draft</Pill>} />
      {step(Mail, 'brand', 'Send email', 'Quick question, {{first_name|there}}')}
      {line}
      {step(Timer, 'warn', 'Wait', '2 days')}
      {line}
      {step(GitBranch, 'info', 'If / else', 'Lead replied')}
      {line}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-line bg-canvas p-2.5"><Pill tone="ok">Yes</Pill><p className="mt-1.5 text-sm font-semibold">Notify team</p></div>
        <div className="rounded-xl border border-line bg-canvas p-2.5"><Pill>No</Pill><p className="mt-1.5 text-sm font-semibold">Follow up</p></div>
      </div>
    </>
  );
}

export function TimelinePanel() {
  const rows = [
    { i: 'E', t: 'Email sent', s: 'Step 1, from mailbox 2', time: 'Day 1', tone: 'brand' as Tone },
    { i: 'W', t: 'Waiting', s: 'Next step in 2 days', time: 'Day 1', tone: 'warn' as Tone },
    { i: 'R', t: 'Reply received', s: 'Sequence stopped, follow-up cancelled', time: 'Day 3', tone: 'ok' as Tone },
    { i: 'T', t: 'Task created', s: 'Teammate asked to reply', time: 'Day 3', tone: 'info' as Tone },
  ];
  return (
    <>
      <Head title="Lead timeline" chip={<Pill>Example</Pill>} />
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.t} className="flex items-center gap-3 py-3">
            <Avatar tone={r.tone}>{r.i}</Avatar>
            <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{r.t}</span><span className="block truncate text-xs text-ink-2">{r.s}</span></span>
            <span className="text-xs text-ink-3">{r.time}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

export function InboxPanel() {
  const rows = [
    { i: 'S', t: 'Sam R.', s: 'Re: Quick question. Can you do Thursday?', time: 'now', Icon: Mail, unread: true },
    { i: 'P', t: 'Priya K.', s: 'Thanks, please send the details.', time: '6m', Icon: MessageCircle, unread: true },
    { i: 'J', t: 'Jo M.', s: 'STOP', time: '1h', Icon: Smartphone, unread: false },
  ];
  return (
    <>
      <Head title="Inbox" chip={<span className="flex gap-1 rounded-full bg-sunken p-1 text-xs font-semibold"><span className="rounded-full bg-surface px-2.5 py-1 shadow-card">All</span><span className="px-2.5 py-1 text-ink-2">Unread</span></span>} />
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.t} className="flex items-center gap-3 py-3">
            <Avatar>{r.i}</Avatar>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 text-sm font-semibold">{r.t}{r.unread && <span className="size-1.5 rounded-full bg-brand-600" />}<r.Icon className="ml-auto size-3.5 text-ink-3" /></span>
              <span className="block truncate text-xs text-ink-2">{r.s}</span>
            </span>
            <span className="text-xs text-ink-3">{r.time}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-ink-3">Email, WhatsApp and SMS replies, each stopping that lead&apos;s sequence.</p>
    </>
  );
}

export function CapacityPanel() {
  return (
    <>
      <Head title="Mailbox capacity" chip={<Pill>Example</Pill>} />
      <div className="rounded-xl bg-sunken p-4">
        <p className="text-xs text-ink-2">Sent today</p>
        <p className="mt-1 font-display text-[40px] leading-none tracking-[-0.02em] tabular-nums">43<span className="text-xl text-ink-3"> / 89</span></p>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-line"><div className="h-full w-[48%] rounded-full bg-brand-600" /></div>
        <p className="mt-2 text-xs text-ink-2">Daily limit you set for this mailbox</p>
      </div>
      <ul className="mt-3 divide-y divide-line text-sm">
        {[['Bounce rate', 'Healthy', 'ok'], ['Complaint rate', 'Healthy', 'ok'], ['Sending window', 'Open now', 'info']].map(([k, v, t]) => (
          <li key={k} className="flex items-center justify-between py-2.5"><span>{k}</span><Pill tone={t as Tone}>{v}</Pill></li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap gap-1.5 text-xs"><span className="rounded-md border border-line px-2 py-1">Weekdays only</span><span className="rounded-md border border-line px-2 py-1">Lead&apos;s time zone</span></div>
    </>
  );
}

export function ChecksPanel() {
  const ok = ['Lead has not unsubscribed', 'Address has not bounced', 'Mailbox is under its daily limit', 'All variables are filled in'];
  return (
    <>
      <Head title="Before every send" chip={<Pill tone="brand">Checked live</Pill>} />
      <ul className="divide-y divide-line">
        {ok.map((t) => (
          <li key={t} className="flex items-center gap-3 py-2.5 text-sm"><span className="grid size-5 place-items-center rounded-full bg-ok-bg text-ok"><Check className="size-3" /></span>{t}</li>
        ))}
        <li className="flex items-center gap-3 py-2.5 text-sm"><span className="grid size-5 place-items-center rounded-full bg-warn-bg text-warn"><Clock className="size-3" /></span><span className="flex-1">Inside sending window</span><Pill tone="warn">Moved to 09:00</Pill></li>
      </ul>
      <div className="mt-3 rounded-xl bg-sunken p-3 text-sm"><p className="font-semibold">If a check fails</p><p className="mt-0.5 text-ink-2">The email waits or stops. It never goes out anyway.</p></div>
    </>
  );
}

export function NumbersPanel() {
  const stat = (k: string, v: string, p: string, t: Tone) => (
    <div className="rounded-xl bg-sunken p-3.5">
      <p className="text-xs text-ink-2">{k}</p>
      <p className="mt-0.5 font-display text-[34px] leading-none tracking-[-0.02em] tabular-nums">{v}</p>
      <div className="mt-2"><Pill tone={t}>{p}</Pill></div>
    </div>
  );
  return (
    <>
      <Head title="Campaign numbers" chip={<Pill>Example</Pill>} />
      <div className="grid grid-cols-2 gap-2.5">
        {stat('Emails sent', '1,240', 'Provider-confirmed', 'ok')}
        {stat('Replies', '86', 'Tracked', 'info')}
        {stat('Opens', '31%', 'Estimated', 'warn')}
        {stat('Bounces', '0.8%', 'Provider-confirmed', 'ok')}
      </div>
      <div className="mt-3 flex gap-2.5 rounded-xl border border-line p-3 text-sm"><Bell className="mt-0.5 size-4 shrink-0 text-warn" /><p className="text-ink-2"><span className="font-semibold text-ink">Why opens are estimates.</span> Mail apps can load images automatically, so an open does not mean a person read it.</p></div>
    </>
  );
}
