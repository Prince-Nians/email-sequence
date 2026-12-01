'use client';

import { Search, Users } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { buttonStyles, Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { displayName, fmtDate, STATUS_TONE, statusLabel, type LeadDto } from '@/features/leads/format';
import { useRemote } from '@/features/leads/hooks';
import { cn } from '@/lib/cn';
import { fetchLeadsPage, type LeadsPage } from './leads-source';

/**
 * Every lead in the workspace, read-only, newest first, with a search box. It is the same list as the Leads page. Choosing
 * which leads receive a campaign is not built (it arrives with launching campaigns in M6), and the page says so.
 */
export function CampaignLeads({ workspaceId }: { workspaceId: string }) {
  const [q, setQ] = useState('');
  const [applied, setApplied] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => { clearTimeout(timer.current); timer.current = setTimeout(() => setApplied(q.trim()), 300); return () => clearTimeout(timer.current); }, [q]);

  const key = `campaign-leads:${workspaceId}:${applied}`;
  const { data: first, loading, error } = useRemote<LeadsPage>(key, () => fetchLeadsPage(workspaceId, { q: applied }));
  const [more, setMore] = useState<{ key: string; items: LeadDto[]; cursor: string | null } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);

  const extra = more?.key === key ? more.items : [];
  const cursor = more?.key === key ? more.cursor : first?.meta.nextCursor ?? null;
  const leads: LeadDto[] = [...(first?.data ?? []), ...extra];
  const total = first?.meta.total ?? 0;
  const searching = applied !== '';

  const loadMore = async () => {
    if (!cursor) return;
    setLoadingMore(true); setMoreError(null);
    try {
      const page = await fetchLeadsPage(workspaceId, { q: applied, cursor });
      setMore({ key, items: [...extra, ...page.data], cursor: page.meta.nextCursor });
    } catch (e) { setMoreError(e instanceof Error ? e.message : 'Could not load more leads.'); } finally { setLoadingMore(false); }
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-xl">
          <p className="font-medium">{first ? `${total.toLocaleString('en-US')} ${total === 1 ? 'lead' : 'leads'}${searching ? ' match' : ' in your workspace'}` : 'Leads'}</p>
          <p className="mt-1 text-sm text-ink-2">Every lead you have, the same as on the Leads page. Choosing which of them receive this campaign arrives with launching campaigns in milestone M6, so nothing here changes the campaign yet.</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
            <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-ink-3" aria-hidden />
            <Input aria-label="Search leads" placeholder="Search name, email, company…" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Link href="/leads" className={buttonStyles({ variant: 'secondary' })}>Open Leads</Link>
        </div>
      </div>

      {error && <p role="alert" className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>}

      <Card className="overflow-hidden">
        {first === undefined && loading ? (
          <div className="grid gap-3 p-5">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>
        ) : leads.length === 0 ? (
          searching
            ? <EmptyState icon={Search} title="No leads match" description="Try a different search." action={<Button variant="secondary" size="sm" onClick={() => setQ('')}>Clear search</Button>} />
            : <EmptyState icon={Users} title="No leads yet" description="Import a CSV or add a lead on the Leads page, and it will show up here." action={<Link href="/leads" className={buttonStyles({ size: 'sm' })}>Go to Leads</Link>} />
        ) : (
          <div className="overflow-x-auto">
            <table className={cn('w-full min-w-[600px] border-collapse text-sm transition-opacity', loading && 'opacity-60')}>
              <caption className="sr-only">All leads in this workspace</caption>
              <thead className="border-b border-line bg-canvas">
                <tr>
                  {['Name', 'Company', 'Status', 'Added'].map((h) => <th key={h} scope="col" className="px-4 py-2.5 text-left text-xs font-medium text-ink-3">{h}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {leads.map((l) => (
                  <tr key={l.id} className="transition-colors hover:bg-canvas">
                    <td className="px-4 py-3"><Link href={`/leads/${l.id}`} className="block font-medium hover:text-brand-700">{displayName(l)}</Link>{(l.firstName || l.lastName) && <span className="block text-ink-2">{l.email}</span>}</td>
                    <td className="px-4 py-3"><span className="block">{l.company ?? <span className="text-ink-3">—</span>}</span>{l.jobTitle && <span className="block text-ink-2">{l.jobTitle}</span>}</td>
                    <td className="px-4 py-3"><Badge tone={STATUS_TONE[l.status]}>{statusLabel(l.status)}</Badge></td>
                    <td className="whitespace-nowrap px-4 py-3 text-ink-2">{fmtDate(l.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {leads.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-sm text-ink-2">
            <span>Showing {leads.length.toLocaleString('en-US')} of {total.toLocaleString('en-US')}</span>
            {moreError && <span role="alert" className="text-danger">{moreError}</span>}
            {cursor && <Button variant="secondary" size="sm" onClick={() => void loadMore()} disabled={loadingMore}>{loadingMore ? 'Loading…' : 'Load more'}</Button>}
          </div>
        )}
      </Card>
    </div>
  );
}
