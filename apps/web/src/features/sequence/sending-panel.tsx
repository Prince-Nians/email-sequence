'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button, buttonStyles } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { CHANNEL_ORDER, CHANNELS, channelStatus, countByChannel, type Channel, type StatusOverrides } from './channels';
import type { Step } from './model';
import { TONE_CLASS } from './step-meta';

const ACTION: Record<Channel, { href?: string; label: string }> = {
  email: { href: '/mailboxes', label: 'Go to Mailboxes' },
  linkedin: { label: 'Task assignment arrives in M7' },
  whatsapp: { label: 'Connect WhatsApp (arrives in M7)' },
  sms: { label: 'Connect SMS (arrives in M7)' },
};

/** What each channel needs before this campaign can send on it, and how many of its steps use the channel. */
export function SendingPanel({ steps, status, emailExtra }: { steps: Step[]; status?: StatusOverrides; /** Mailbox choice and test sending, shown inside the Email card. */ emailExtra?: ReactNode }) {
  const counts = countByChannel(steps);
  return (
    <div className="mx-auto grid max-w-2xl gap-4">
      <p className="text-sm text-ink-2">Choose how this campaign reaches people. Only email can send today; LinkedIn is tasks for your team, and WhatsApp and SMS can be drafted but not sent until they are connected.</p>
      {CHANNEL_ORDER.map((id) => {
        const c = CHANNELS[id];
        const Icon = c.icon;
        const a = ACTION[id];
        const used = counts[id];
        const st = channelStatus(id, status);
        return (
          <Card key={id} className="p-5">
            <div className="flex items-start gap-4">
              <span className={`grid size-10 shrink-0 place-items-center rounded-lg ${TONE_CLASS[c.tone]}`}><Icon className="size-5" aria-hidden /></span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold">{c.label}</h3>
                  <Badge tone={st.tone}>{st.text}</Badge>
                  <span className="text-sm text-ink-3">{used === 0 ? 'Not used in this sequence yet' : `${used} ${used === 1 ? 'step' : 'steps'} in this sequence`}</span>
                </div>
                <p className="mt-1.5 text-sm text-ink-2">{c.detail}</p>
                {id === 'email' && emailExtra && <div className="mt-4 grid gap-4">{emailExtra}</div>}
                <div className="mt-4">
                  {a.href
                    ? <Link href={a.href} className={buttonStyles({ variant: 'secondary', size: 'sm' })}>{a.label}</Link>
                    : <Button variant="secondary" size="sm" disabled>{a.label}</Button>}
                </div>
              </div>
            </div>
          </Card>
        );
      })}
    </div>
  );
}
