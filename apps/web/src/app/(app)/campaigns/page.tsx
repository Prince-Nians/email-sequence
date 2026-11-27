import { GitBranch, ListChecks, Send, ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/shell/page-header';
import { Card } from '@/components/ui/card';
import { IconTile } from '@/components/ui/empty-state';
import { CreateCampaign } from './create-dialog';

export const metadata: Metadata = { title: 'Campaigns' };

const POINTS = [
  { icon: ListChecks, title: 'Every lead runs on their own', text: 'Each lead has their own place in the sequence, so a failure for one never restarts the rest.' },
  { icon: GitBranch, title: 'Branch on what people do', text: 'Send different follow-ups depending on replies, clicks, tags or lead fields.' },
  { icon: ShieldCheck, title: 'Safe by default', text: 'Replies, bounces and unsubscribes stop future sends, even for emails already queued.' },
];

export default function CampaignsPage() {
  return (
    <>
      <PageHeader title="Campaigns" description="Sequences that reach leads by email and other channels." actions={<CreateCampaign />} />
      <Card className="overflow-hidden">
        <div className="grid grid-cols-[1fr_repeat(4,5.5rem)] gap-4 border-b border-line bg-canvas px-5 py-2.5 text-xs font-medium text-ink-3 max-md:hidden">
          <span>Name</span><span>Leads</span><span>Sent</span><span>Replies</span><span>Bounced</span>
        </div>
        <div className="flex flex-col items-center px-6 py-14 text-center">
          <IconTile icon={Send} size="lg" />
          <h2 className="mt-5 font-display t-h5">No campaigns yet</h2>
          <p className="mt-1 max-w-sm text-sm text-ink-2">Create a campaign to build your first sequence. You can save it as a draft and launch it later.</p>
          <div className="mt-5"><CreateCampaign label="Create your first campaign" /></div>
        </div>
      </Card>
      <div className="mt-6 grid gap-4 md:grid-cols-3">
        {POINTS.map(({ icon: Icon, title, text }) => (
          <div key={title} className="group rounded-lg border border-line bg-surface p-4 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-brand-500/40 hover:shadow-lift">
            <span className="grid size-8 place-items-center rounded-md bg-brand-50 text-brand-700 transition-transform duration-200 group-hover:scale-110"><Icon className="size-4" aria-hidden /></span>
            <p className="mt-3 font-medium">{title}</p>
            <p className="mt-1 text-sm text-ink-2">{text}</p>
          </div>
        ))}
      </div>
    </>
  );
}
