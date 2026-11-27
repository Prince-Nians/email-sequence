import { Bell, GitBranch, Mail, Send, Timer, Users } from 'lucide-react';
import { LogoMark } from '@/components/brand/logo';
import { TONE_CLASS } from '@/features/sequence/step-meta';
import { cn } from '@/lib/cn';

function Step({ icon: Icon, tone, title, sub, className }: { icon: typeof Mail; tone: keyof typeof TONE_CLASS; title: string; sub: string; className?: string }) {
  return (
    <div className={cn('flex items-center gap-3 rounded-lg border border-line bg-surface px-3.5 py-2.5 shadow-card', className)}>
      <span className={cn('grid size-8 shrink-0 place-items-center rounded-lg', TONE_CLASS[tone])}><Icon className="size-4" /></span>
      <span className="min-w-0"><span className="block text-sm font-medium">{title}</span><span className="block truncate text-xs text-ink-2">{sub}</span></span>
    </div>
  );
}
const Line = () => <span className="flow-line mx-auto block h-4" />;

/** Static, illustrative window. Not a live view of any data. */
export function ProductMock() {
  return (
    <div aria-hidden className="mx-auto w-full max-w-5xl overflow-hidden rounded-xl border border-white/25 bg-surface text-ink shadow-[0_50px_90px_-30px_rgb(20_10_80/0.65)] ring-1 ring-black/5">
      <div className="flex items-center gap-2 border-b border-line bg-canvas px-4 py-2.5">
        <span className="size-2.5 rounded-full bg-line-strong" /><span className="size-2.5 rounded-full bg-line-strong" /><span className="size-2.5 rounded-full bg-line-strong" />
        <span className="mx-auto rounded-md border border-line bg-surface px-10 py-0.5 text-xs text-ink-3">app.niansmail.com/campaigns</span>
      </div>
      <div className="grid grid-cols-[168px_1fr] max-sm:grid-cols-1">
        <div className="hidden border-r border-line bg-surface p-3 sm:block">
          <div className="mb-3 flex items-center gap-2 px-1"><LogoMark className="size-6" /><span className="text-sm font-semibold">NiansMail</span></div>
          {[['Home', Users], ['Campaigns', Send], ['Leads', Users], ['Mailboxes', Mail]].map(([l, I], i) => {
            const Icon = I as typeof Mail;
            return <div key={l as string} className={cn('mb-0.5 flex h-8 items-center gap-2.5 rounded-md px-2.5 text-sm font-medium', i === 1 ? 'bg-brand-50 text-brand-700' : 'text-ink-2')}><Icon className="size-[15px]" />{l as string}</div>;
          })}
        </div>
        <div className="dot-canvas bg-canvas p-5 sm:p-7">
          <div className="mx-auto max-w-md">
            <div className="mb-1 flex justify-center"><span className="inline-flex items-center gap-2 rounded-sm bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700"><span className="size-2 rounded-full bg-brand-600" />Lead enters the sequence</span></div>
            <Line />
            <Step icon={Mail} tone="brand" title="Send email" sub="Quick question, {{first_name|there}}" />
            <Line />
            <Step icon={Timer} tone="warn" title="Wait" sub="2 days" />
            <Line />
            <div className="rounded-lg border border-line bg-surface shadow-card">
              <div className="flex items-center gap-3 px-3.5 py-2.5"><span className={cn('grid size-8 place-items-center rounded-lg', TONE_CLASS.info)}><GitBranch className="size-4" /></span><span><span className="block text-sm font-medium">If / else</span><span className="block text-xs text-ink-2">Lead replied</span></span></div>
              <div className="grid grid-cols-2 gap-2 border-t border-line bg-canvas/60 p-2.5">
                <div className="rounded-md border border-line bg-surface p-2"><span className={cn('mb-1.5 inline-block rounded-sm px-1.5 py-0.5 text-[11px] font-medium', TONE_CLASS.ok)}>Yes</span><Step icon={Bell} tone="neutral" title="Notify team" sub="Positive reply" className="shadow-none" /></div>
                <div className="rounded-md border border-line bg-surface p-2"><span className={cn('mb-1.5 inline-block rounded-sm px-1.5 py-0.5 text-[11px] font-medium', TONE_CLASS.neutral)}>No</span><Step icon={Mail} tone="brand" title="Follow up" sub="Day 5" className="shadow-none" /></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
