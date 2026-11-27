'use client';

import { CheckCircle2, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Hammer } from 'lucide-react';
import { cn } from '@/lib/cn';
import { SequenceBuilder } from '@/features/sequence/builder';
import { SettingsPanel } from '@/features/sequence/settings-panel';
import { defaultSettings, validateSettings, type CampaignSettings } from '@/features/sequence/settings';
import { countSteps, type Issue, type Step } from '@/features/sequence/model';

const TABS = [
  { id: 'sequence', label: 'Sequence', note: '' },
  { id: 'leads', label: 'Leads', note: 'Choose who receives this campaign from your lead lists and segments. Leads arrive in milestone M3.' },
  { id: 'mailboxes', label: 'Mailboxes', note: 'Pick the mailboxes that send for this campaign and set daily limits. Mailboxes arrive in milestone M4.' },
  { id: 'settings', label: 'Settings', note: '' },
  { id: 'activity', label: 'Activity', note: 'Every send, reply and failure for this campaign, per lead. It fills in after launch.' },
  { id: 'report', label: 'Report', note: 'Step-by-step performance, with each number labelled as provider-confirmed, tracked or estimated.' },
] as const;

export function CampaignEditor() {
  const [name, setName] = useState('Untitled campaign');
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('sequence');
  const [settings, setSettings] = useState<CampaignSettings>(() => defaultSettings(Intl.DateTimeFormat().resolvedOptions().timeZone));
  const [stats, setStats] = useState<{ steps: number; issues: Issue[] }>({ steps: 0, issues: [] });
  const current = TABS.find((t) => t.id === tab)!;

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1.5 text-sm text-ink-2">
        <Link href="/campaigns" className="hover:text-ink">Campaigns</Link>
        <ChevronRight className="size-3.5" aria-hidden />
        <span>{name || 'Untitled campaign'}</span>
      </nav>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <label htmlFor="campaign-name" className="sr-only">Campaign name</label>
          <Input id="campaign-name" value={name} onChange={(e) => setName(e.target.value)} className="h-10 w-72 border-transparent text-xl font-semibold hover:border-line-strong" />
          <Badge>Draft</Badge>
        </div>
        <div className="flex items-center gap-2 text-sm">
          {stats.steps > 0 && (stats.issues.length === 0
            ? <Badge tone="ok"><CheckCircle2 className="size-3" aria-hidden />Ready to publish</Badge>
            : <Badge tone="warn">{stats.issues.length + validateSettings(settings).length} to fix before publishing</Badge>)}
          <span className="text-ink-3">{stats.steps} {stats.steps === 1 ? 'step' : 'steps'}</span>
        </div>
      </div>

      <div role="tablist" aria-label="Campaign sections" className="mt-4 flex gap-1 overflow-x-auto border-b border-line">
        {TABS.map((t) => (
          <button key={t.id} role="tab" type="button" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={cn('-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors', tab === t.id ? 'border-ink text-ink' : 'border-transparent text-ink-2 hover:text-ink')}>
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" className="py-8">
        {/* Builder stays mounted so the draft survives tab switches. */}
        <div hidden={tab !== 'sequence'}>
          <SequenceBuilder onStats={(s: Step[], issues) => setStats({ steps: countSteps(s), issues })} />
        </div>
        <div hidden={tab !== 'settings'}><SettingsPanel value={settings} onChange={setSettings} /></div>
        {tab !== 'sequence' && tab !== 'settings' && (
          <Card><EmptyState icon={Hammer} title={`${current.label} is not built yet`} description={current.note} /></Card>
        )}
      </div>
    </>
  );
}
