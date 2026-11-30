'use client';

import { Plus } from 'lucide-react';
import { cn } from '@/lib/cn';
import { CHANNEL_ORDER, CHANNELS, channelStatus, countByChannel, type Channel, type StatusOverrides } from './channels';
import type { Step } from './model';
import { TONE_CLASS, type Tone } from './step-meta';

const DOT_CLASS: Record<Tone, string> = {
  brand: 'bg-brand-600', warn: 'bg-warn', info: 'bg-info', ok: 'bg-ok', neutral: 'bg-ink-3', danger: 'bg-danger',
};

/**
 * One slim row at the top of the editor: a small button per channel that adds a step on that channel to the end of the
 * sequence. The full explanation of each channel (what it needs, where it stands) lives in the Sending tab; here it is a
 * hover hint and a coloured dot, so the row stays small.
 */
export function ChannelBar({ steps, onAdd, status }: { steps: Step[]; onAdd: (c: Channel) => void; status?: StatusOverrides }) {
  const counts = countByChannel(steps);
  return (
    <div role="group" aria-label="Add a step by channel" className="mt-3 flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-xs text-ink-3">Add step</span>
      {CHANNEL_ORDER.map((id) => {
        const c = CHANNELS[id];
        const Icon = c.icon;
        const used = counts[id];
        const st = channelStatus(id, status);
        return (
          <button key={id} type="button" onClick={() => onAdd(id)} title={`${c.label}: ${c.tagline}. ${st.text}.`}
            aria-label={`Add a ${c.label} step. ${st.text}.${used ? ` ${used} in this campaign.` : ''}`}
            className={cn('group inline-flex h-7 items-center gap-1.5 rounded-full border bg-surface pl-1 pr-2.5 text-xs font-medium transition-colors hover:border-brand-500/60 hover:bg-brand-50 active:scale-[0.98]',
              used > 0 ? 'border-brand-500/60' : 'border-line')}>
            <span className={cn('grid size-5 shrink-0 place-items-center rounded-full', TONE_CLASS[c.tone])}><Icon className="size-3" aria-hidden /></span>
            {c.label}
            <span className={cn('size-1.5 rounded-full', DOT_CLASS[st.tone])} aria-hidden />
            {used > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-[11px] leading-4 text-white">{used}</span>}
            <Plus className="size-3 text-ink-3 transition-colors group-hover:text-brand-700" aria-hidden />
          </button>
        );
      })}
    </div>
  );
}
