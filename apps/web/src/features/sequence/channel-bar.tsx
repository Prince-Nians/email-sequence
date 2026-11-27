'use client';

import { Plus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/cn';
import { CHANNEL_ORDER, CHANNELS, countByChannel, type Channel } from './channels';
import type { Step } from './model';
import { TONE_CLASS } from './step-meta';

/**
 * The channels a campaign can use, always visible at the top of the editor. Each card says what the channel does and
 * where it stands today, and a click adds a step on that channel to the end of the sequence.
 */
export function ChannelBar({ steps, onAdd }: { steps: Step[]; onAdd: (c: Channel) => void }) {
  const counts = countByChannel(steps);
  return (
    <section aria-labelledby="channels-heading" className="mt-5">
      <h2 id="channels-heading" className="mb-2 text-sm font-medium text-ink-2">Channels</h2>
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {CHANNEL_ORDER.map((id) => {
          const c = CHANNELS[id];
          const Icon = c.icon;
          const used = counts[id];
          return (
            <li key={id}>
              <button type="button" onClick={() => onAdd(id)} aria-label={`Add a ${c.label} step. ${c.status}.${used ? ` ${used} in this campaign.` : ''}`}
                className={cn('group flex h-full w-full flex-col gap-2.5 rounded-lg border bg-surface p-3.5 text-left shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-brand-500/50 hover:shadow-lift active:scale-[0.99]',
                  used > 0 ? 'border-brand-500/60' : 'border-line')}>
                <span className="flex items-start justify-between gap-2">
                  <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg', TONE_CLASS[c.tone])}><Icon className="size-[18px]" aria-hidden /></span>
                  <span className="grid size-6 place-items-center rounded-full text-ink-3 transition-colors group-hover:bg-brand-50 group-hover:text-brand-700"><Plus className="size-3.5" aria-hidden /></span>
                </span>
                <span>
                  <span className="flex items-center gap-2 font-semibold">{c.label}{used > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-xs font-medium text-white">{used}</span>}</span>
                  <span className="mt-0.5 block text-sm text-ink-2">{c.tagline}</span>
                </span>
                <Badge tone={c.statusTone} className="mt-auto w-fit">{c.status}</Badge>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
