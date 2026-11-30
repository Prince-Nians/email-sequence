import { GitBranch, ListChecks, ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/shell/page-header';
import { CampaignsView } from '@/features/campaigns/campaigns-view';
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
      <CampaignsView />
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
