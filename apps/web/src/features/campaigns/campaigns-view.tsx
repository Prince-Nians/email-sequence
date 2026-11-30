'use client';

import type { CampaignSummaryDto } from '@niansmail/shared';
import { Send, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useActiveWorkspace } from '@/components/session/me-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { IconTile } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { useRemote } from '@/features/leads/hooks';
import { relativeTime } from '@/features/mailboxes/format';
import { useMailboxes } from '@/features/mailboxes/hooks';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { CreateCampaign } from '@/app/(app)/campaigns/create-dialog';

const GRID = 'md:grid-cols-[minmax(0,2fr)_6rem_minmax(0,1.2fr)_minmax(0,1.4fr)_minmax(0,1fr)_2.5rem]';

/** The workspace's saved campaign drafts. Nothing here is running: leads, sends and replies stay empty until campaigns can launch. */
export function CampaignsView() {
  const ws = useActiveWorkspace();
  const { data, error, loading, reload } = useRemote<CampaignSummaryDto[]>(`campaigns:${ws.id}`, () => api<CampaignSummaryDto[]>(`/workspaces/${ws.id}/campaigns`));
  const { mailboxes } = useMailboxes();
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const mailboxName = (id: string | null) => (id ? mailboxes?.find((m) => m.id === id)?.email ?? 'Removed mailbox' : 'Not chosen yet');

  const remove = async (c: CampaignSummaryDto) => {
    if (!window.confirm(`Delete "${c.name}"? The draft is removed from your list.`)) return;
    try { await api(`/workspaces/${ws.id}/campaigns/${c.id}`, { method: 'DELETE' }); setNotice({ tone: 'ok', text: `Deleted ${c.name}.` }); reload(); }
    catch (e) { setNotice({ tone: 'error', text: e instanceof ApiError ? e.message : 'Something went wrong. Try again.' }); }
  };

  return (
    <>
      {notice && <p role={notice.tone === 'error' ? 'alert' : 'status'} className={cn('mb-4 rounded-lg border px-3 py-2 text-sm', notice.tone === 'ok' ? 'border-ok/30 bg-ok-bg text-ok' : 'border-danger/30 bg-danger-bg text-danger')}>{notice.text}</p>}
      {loading && !data && <Card className="p-5"><div className="grid gap-3"><Skeleton className="h-6 w-1/3" /><Skeleton className="h-12 w-full" /></div></Card>}
      {error && !data && <Card className="p-6 text-sm"><p role="alert" className="text-danger">{error}</p><Button className="mt-3" variant="secondary" size="sm" onClick={reload}>Try again</Button></Card>}
      {data && data.length === 0 && (
        <Card className="flex flex-col items-center px-6 py-14 text-center">
          <IconTile icon={Send} size="lg" />
          <h2 className="mt-5 font-display t-h5">No campaigns yet</h2>
          <p className="mt-1 max-w-sm text-sm text-ink-2">Create a campaign to build your first sequence. You can save it as a draft, send test emails to yourself, and launch it later.</p>
          <div className="mt-5"><CreateCampaign label="Create your first campaign" /></div>
        </Card>
      )}
      {data && data.length > 0 && (
        <Card className="overflow-hidden">
          <div className={cn('hidden gap-4 border-b border-line bg-canvas px-5 py-2.5 text-xs font-medium text-ink-3 md:grid', GRID)}>
            <span>Name</span><span>Status</span><span>Steps</span><span>Sends from</span><span>Updated</span><span><span className="sr-only">Actions</span></span>
          </div>
          <ul>
            {data.map((c) => (
              <li key={c.id} className={cn('grid items-center gap-x-4 gap-y-1 border-b border-line px-5 py-3.5 last:border-b-0 hover:bg-canvas', GRID)}>
                <Link href={`/campaigns/${c.id}`} className="min-w-0 truncate font-medium hover:text-brand-700">{c.name}</Link>
                <div><Badge>{c.status === 'draft' ? 'Draft' : c.status}</Badge></div>
                <p className="text-sm text-ink-2">{c.stepCount} {c.stepCount === 1 ? 'step' : 'steps'}, {c.emailCount} {c.emailCount === 1 ? 'email' : 'emails'}</p>
                <p className="truncate text-sm text-ink-2">{mailboxName(c.mailboxId)}</p>
                <p className="text-sm text-ink-3">{relativeTime(c.updatedAt)}</p>
                <Button variant="ghost" size="sm" aria-label={`Delete ${c.name}`} onClick={() => void remove(c)}><Trash2 className="size-4" aria-hidden /></Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
