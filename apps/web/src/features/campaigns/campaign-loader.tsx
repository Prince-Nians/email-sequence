'use client';

import type { CampaignDto } from '@niansmail/shared';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useActiveWorkspace } from '@/components/session/me-provider';
import { useRemote } from '@/features/leads/hooks';
import { api } from '@/lib/api';
import { CampaignEditor } from './campaign-editor';

/** Loads a saved draft and opens it in the editor. A draft that does not exist (or is another workspace's) says so. */
export function CampaignLoader({ id }: { id: string }) {
  const ws = useActiveWorkspace();
  const { data, error, reload } = useRemote<CampaignDto>(`campaign:${ws.id}:${id}`, () => api<CampaignDto>(`/workspaces/${ws.id}/campaigns/${id}`));
  if (data) return <CampaignEditor key={data.id} initial={data} />;
  if (error) {
    return (
      <Card className="max-w-lg p-6">
        <h1 className="font-display t-h5">We could not open this campaign</h1>
        <p role="alert" className="mt-2 text-sm text-ink-2">{error}</p>
        <div className="mt-4 flex gap-2"><Button variant="secondary" size="sm" onClick={reload}>Try again</Button><Link href="/campaigns" className="inline-flex h-8 items-center px-3 text-sm text-ink-2 hover:text-ink">Back to campaigns</Link></div>
      </Card>
    );
  }
  return <div className="grid max-w-2xl gap-3"><Skeleton className="h-8 w-1/3" /><Skeleton className="h-10 w-full" /><Skeleton className="h-64 w-full" /></div>;
}
