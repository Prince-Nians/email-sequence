'use client';

import { ArrowDown, ArrowUp, Download, Filter, Search, Upload, UserPlus, Users, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button, buttonStyles } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { AddLeadDialog } from './add-lead-dialog';
import { BulkBar } from './bulk-bar';
import { FilterBuilder } from './filter-builder';
import { countRules, emptyGroup, toCondition, type UiGroup } from './filter-model';
import { SaveSegmentDialog } from './save-segment-dialog';
import { displayName, fmtDate, STATUS_TONE, statusLabel, type LeadDto } from './format';
import { useLeadsWorkspace, useRemote } from './hooks';

type SortKey = 'createdAt' | 'name' | 'company' | 'email';
interface Page { data: LeadDto[]; meta: { nextCursor: string | null; total?: number } }
const PAGE = 50;

function SortHead({ label, k, sort, dir, onSort, className }: { label: string; k: SortKey; sort: SortKey; dir: 'asc' | 'desc'; onSort: (k: SortKey) => void; className?: string }) {
  const active = sort === k;
  return (
    <th scope="col" aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={cn('px-4 py-2.5 text-left text-xs font-medium text-ink-3', className)}>
      <button type="button" onClick={() => onSort(k)} className={cn('inline-flex items-center gap-1 hover:text-ink', active && 'text-ink')}>
        {label}{active && (dir === 'asc' ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />)}
      </button>
    </th>
  );
}

export function LeadsTable({ initialListId, initialSegmentId, initialQuery }: { initialListId?: string; initialSegmentId?: string; initialQuery?: string }) {
  const { path, ws, meta, reloadMeta, canWrite, canExport } = useLeadsWorkspace();
  const [q, setQ] = useState(initialQuery ?? '');
  const [applied, setApplied] = useState(initialQuery ?? '');
  const [sort, setSort] = useState<SortKey>('createdAt');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');
  const [listId, setListId] = useState(initialListId ?? '');
  const [segmentId, setSegmentId] = useState(initialSegmentId ?? '');
  const [filterUi, setFilterUi] = useState<UiGroup>(() => ({ ...emptyGroup(), id: 'root' }));
  const [showFilters, setShowFilters] = useState(false);
  const [extra, setExtra] = useState<{ key: string; items: LeadDto[]; cursor: string | null } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [allMatching, setAllMatching] = useState(false);
  const [adding, setAdding] = useState(false);
  const [savingSegment, setSavingSegment] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Debounce the search box so every keystroke is not a request.
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => { clearTimeout(timer.current); timer.current = setTimeout(() => setApplied(q.trim()), 300); return () => clearTimeout(timer.current); }, [q]);

  const condition = useMemo(() => toCondition(filterUi), [filterUi]);
  const filterJson = condition ? JSON.stringify(condition) : '';
  const params = useMemo(() => {
    const p = new URLSearchParams({ sort, dir });
    if (applied) p.set('q', applied);
    if (listId) p.set('listId', listId);
    if (segmentId) p.set('segmentId', segmentId);
    if (filterJson) p.set('filter', filterJson);
    return p;
  }, [sort, dir, applied, listId, segmentId, filterJson]);
  const key = `${ws.id}?${params.toString()}`;

  const { data: first, loading, error: loadError, reload } = useRemote<Page>(key, async () => {
    const r = await fetch(`/api/v1${path('/leads')}?${new URLSearchParams([...params, ['limit', String(PAGE)], ['total', '1']])}`, { credentials: 'same-origin' });
    const body = await r.json();
    if (!r.ok) throw new ApiError(r.status, body?.error?.code ?? 'INTERNAL', body?.error?.message ?? 'Something went wrong. Try again.');
    return body as Page;
  });

  const extraItems = extra?.key === key ? extra.items : [];
  const cursor = extra?.key === key ? extra.cursor : first?.meta.nextCursor ?? null;
  const leads = [...(first?.data ?? []), ...extraItems];
  const total = first?.meta.total ?? 0;
  const filtering = Boolean(applied || listId || segmentId || condition);
  const ruleCount = countRules(condition);

  const loadMore = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const res = await fetch(`/api/v1${path('/leads')}?${new URLSearchParams([...params, ['limit', String(PAGE)], ['cursor', cursor]])}`, { credentials: 'same-origin' });
      const body = (await res.json()) as Page & { error?: { message: string } };
      if (!res.ok) throw new Error(body.error?.message ?? 'Could not load more leads.');
      setExtra({ key, items: [...extraItems, ...body.data], cursor: body.meta.nextCursor });
    } catch (e) { setError((e as Error).message); } finally { setLoadingMore(false); }
  };

  const onSort = (k: SortKey) => { if (k === sort) setDir((d) => (d === 'asc' ? 'desc' : 'asc')); else { setSort(k); setDir(k === 'createdAt' ? 'desc' : 'asc'); } clearSelection(); };
  const clearSelection = () => { setSelected(new Set()); setAllMatching(false); };
  const clearFilters = () => { setQ(''); setApplied(''); setListId(''); setSegmentId(''); setFilterUi({ ...emptyGroup(), id: 'root' }); clearSelection(); };
  const afterChange = (message: string) => { setNotice(message); setError(null); clearSelection(); reload(); reloadMeta(); };

  const pageAllSelected = leads.length > 0 && leads.every((l) => selected.has(l.id));
  const toggleAll = () => { if (pageAllSelected) clearSelection(); else setSelected(new Set(leads.map((l) => l.id))); };
  const toggle = (id: string) => { setAllMatching(false); setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }); };
  const selectionCount = allMatching ? total : selected.size;

  const exportHref = `/api/v1${path('/leads/export')}?${new URLSearchParams([...params].filter(([k]) => k !== 'sort' && k !== 'dir'))}`;
  const shownError = error ?? loadError;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-60 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-ink-3" aria-hidden />
          <Input aria-label="Search leads" placeholder="Search name, email, company…" className="pl-9" value={q} onChange={(e) => { setQ(e.target.value); clearSelection(); }} />
        </div>
        <Select aria-label="Segment" className="w-44" value={segmentId} onChange={(e) => { setSegmentId(e.target.value); clearSelection(); }}>
          <option value="">All leads</option>
          {meta.segments.length > 0 && <optgroup label="Segments">{meta.segments.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.count})</option>)}</optgroup>}
        </Select>
        <Select aria-label="List" className="w-40" value={listId} onChange={(e) => { setListId(e.target.value); clearSelection(); }}>
          <option value="">Any list</option>
          {meta.lists.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.count})</option>)}
        </Select>
        <Button variant={showFilters || ruleCount ? 'brand' : 'secondary'} onClick={() => setShowFilters((s) => !s)} aria-expanded={showFilters}>
          <Filter className="size-4" aria-hidden />Filters{ruleCount > 0 && <span className="rounded-full bg-white/25 px-1.5 text-xs">{ruleCount}</span>}
        </Button>
        <div className="ml-auto flex flex-wrap gap-2">
          {canExport && <a href={exportHref} download className={buttonStyles({ variant: 'secondary' })}><Download className="size-4" aria-hidden />Export</a>}
          {canWrite && <Link href="/leads/import" className={buttonStyles({ variant: 'secondary' })}><Upload className="size-4" aria-hidden />Import CSV</Link>}
          {canWrite && <Button onClick={() => setAdding(true)}><UserPlus className="size-4" aria-hidden />Add lead</Button>}
        </div>
      </div>

      {showFilters && (
        <Card className="pop-in p-4">
          <FilterBuilder value={filterUi} onChange={(g) => { setFilterUi(g); clearSelection(); }} meta={meta} />
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <Button variant="secondary" size="sm" disabled={!condition} onClick={() => setSavingSegment(true)}>Save as segment</Button>
            <Button variant="ghost" size="sm" disabled={!filtering} onClick={clearFilters}>Clear all</Button>
            <p className="ml-auto text-xs text-ink-3">Conditions you have not finished filling in are ignored.</p>
          </div>
        </Card>
      )}

      {notice && <p role="status" className="pop-in flex items-center justify-between rounded-lg border border-ok/30 bg-ok-bg px-3 py-2 text-sm text-ok">{notice}<button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}><X className="size-4" /></button></p>}
      {shownError && <p role="alert" className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger">{shownError}</p>}

      {selectionCount > 0 && canWrite && (
        <BulkBar count={selectionCount} meta={meta} path={path} onDone={afterChange} onError={setError}
          selection={allMatching ? { all: true, ...(condition ? { filter: condition } : {}), ...(applied ? { q: applied } : {}), ...(listId ? { listId } : {}) } : { ids: [...selected] }}
          segmentActive={Boolean(segmentId)} />
      )}
      {pageAllSelected && !allMatching && total > leads.length && canWrite && !segmentId && (
        <p className="rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-700">All {leads.length} leads on this page are selected. <button type="button" className="font-semibold underline" onClick={() => setAllMatching(true)}>Select all {total.toLocaleString('en-US')} matching leads</button></p>
      )}
      {allMatching && <p className="rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-700">All {total.toLocaleString('en-US')} matching leads are selected. <button type="button" className="font-semibold underline" onClick={clearSelection}>Clear selection</button></p>}

      <Card className="overflow-hidden">
        {first === undefined && loading ? (
          <div className="grid gap-3 p-5">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>
        ) : leads.length === 0 ? (
          filtering
            ? <EmptyState icon={Search} title="No leads match" description="Try a different search or remove a filter." action={<Button variant="secondary" size="sm" onClick={clearFilters}>Clear filters</Button>} />
            : <EmptyState icon={Users} title="No leads yet" description="Import a CSV or add a lead by hand. Everything you add shows up here, ready to filter and put into a campaign."
                action={canWrite ? <div className="flex gap-2"><Link href="/leads/import" className={buttonStyles({ size: 'sm' })}>Import CSV</Link><Button variant="secondary" size="sm" onClick={() => setAdding(true)}>Add a lead</Button></div> : undefined} />
        ) : (
          <div className="overflow-x-auto">
            <table className={cn('w-full min-w-[760px] border-collapse text-sm transition-opacity', loading && 'opacity-60')}>
              <caption className="sr-only">Leads</caption>
              <thead className="border-b border-line bg-canvas">
                <tr>
                  <th scope="col" className="w-10 px-4 py-2.5"><input type="checkbox" aria-label="Select all leads on this page" checked={pageAllSelected} onChange={toggleAll} disabled={!canWrite} className="size-4 accent-[var(--color-brand-600)]" /></th>
                  <SortHead label="Name" k="name" sort={sort} dir={dir} onSort={onSort} />
                  <SortHead label="Company" k="company" sort={sort} dir={dir} onSort={onSort} />
                  <th scope="col" className="px-4 py-2.5 text-left text-xs font-medium text-ink-3">Status</th>
                  <th scope="col" className="px-4 py-2.5 text-left text-xs font-medium text-ink-3">Tags</th>
                  <SortHead label="Added" k="createdAt" sort={sort} dir={dir} onSort={onSort} />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {leads.map((l) => (
                  <tr key={l.id} className={cn('transition-colors hover:bg-canvas', selected.has(l.id) && 'bg-brand-50/50')}>
                    <td className="px-4 py-3"><input type="checkbox" aria-label={`Select ${displayName(l)}`} checked={selected.has(l.id)} onChange={() => toggle(l.id)} disabled={!canWrite} className="size-4 accent-[var(--color-brand-600)]" /></td>
                    <td className="px-4 py-3"><Link href={`/leads/${l.id}`} className="block font-medium hover:text-brand-700">{displayName(l)}</Link>{(l.firstName || l.lastName) && <span className="block text-ink-2">{l.email}</span>}</td>
                    <td className="px-4 py-3"><span className="block">{l.company ?? <span className="text-ink-3">—</span>}</span>{l.jobTitle && <span className="block text-ink-2">{l.jobTitle}</span>}</td>
                    <td className="px-4 py-3"><Badge tone={STATUS_TONE[l.status]}>{statusLabel(l.status)}</Badge></td>
                    <td className="px-4 py-3"><span className="flex flex-wrap gap-1">{l.tags.slice(0, 2).map((t) => <Badge key={t}>{t}</Badge>)}{l.tags.length > 2 && <Badge>+{l.tags.length - 2}</Badge>}</span></td>
                    <td className="whitespace-nowrap px-4 py-3 text-ink-2">{fmtDate(l.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {leads.length > 0 && (
          <div className="flex items-center justify-between border-t border-line px-4 py-3 text-sm text-ink-2">
            <span>Showing {leads.length.toLocaleString('en-US')} of {total.toLocaleString('en-US')}</span>
            {cursor && <Button variant="secondary" size="sm" onClick={loadMore} disabled={loadingMore}>{loadingMore ? 'Loading…' : 'Load more'}</Button>}
          </div>
        )}
      </Card>

      <AddLeadDialog open={adding} onClose={() => setAdding(false)} path={path} meta={meta} onCreated={(name) => { setAdding(false); afterChange(`${name} was added.`); }} />
      <SaveSegmentDialog open={savingSegment} onClose={() => setSavingSegment(false)} path={path} condition={condition} customFields={meta.customFields} onSaved={(name) => { setSavingSegment(false); setNotice(`Segment “${name}” saved. Pick it from the segment menu any time.`); reloadMeta(); }} />
    </div>
  );
}
