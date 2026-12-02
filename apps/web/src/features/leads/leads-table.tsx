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
import { allColumns, isWebAddress, safeHref, visibleColumns, type LeadColumn, type SortKey } from './columns';
import { ColumnsMenu } from './columns-menu';
import { STATUS_TONE, statusLabel, type LeadDto } from './format';
import { useLeadsWorkspace, useRemote } from './hooks';
import { useHiddenColumns } from './use-hidden-columns';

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

const displayNameOf = (l: LeadDto) => [l.firstName, l.lastName].filter(Boolean).join(' ') || l.email;

/** One cell. Text is cut short with the full value in the tooltip; web addresses are links only when they are ordinary http(s) addresses. */
function Cell({ col, lead, members }: { col: LeadColumn; lead: LeadDto; members: { userId: string; name: string; email: string }[] }) {
  const text = col.text(lead, { members });
  const empty = <span className="text-ink-3">—</span>;
  const base = 'px-4 py-3';
  if (col.kind === 'name') {
    return <td className={cn(base, 'sticky left-10 z-10 min-w-48 bg-inherit shadow-[1px_0_0_var(--color-line)]')}><Link href={`/leads/${lead.id}`} className="block max-w-64 truncate font-medium hover:text-brand-700" title={text}>{text}</Link></td>;
  }
  if (col.kind === 'status') return <td className={cn(base, 'whitespace-nowrap')}><Badge tone={STATUS_TONE[lead.status]}>{text}</Badge></td>;
  if (col.kind === 'tags') return <td className={base}>{lead.tags.length ? <span className="flex max-w-64 flex-wrap gap-1">{lead.tags.map((t) => <Badge key={t}>{t}</Badge>)}</span> : empty}</td>;
  if (col.kind === 'link' || (col.fields[0] === 'custom' && isWebAddress(text))) {
    const href = safeHref(text);
    const shown = text.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
    return <td className={cn(base, 'whitespace-nowrap')}>{!text ? empty : href ? <a href={href} target="_blank" rel="noopener noreferrer" title={text} className="block max-w-56 truncate text-brand-700 hover:underline">{shown}</a> : <span className="block max-w-56 truncate" title={text}>{text}</span>}</td>;
  }
  return <td className={cn(base, 'whitespace-nowrap text-ink-2')}>{text ? <span className="block max-w-64 truncate" title={text}>{text}</span> : empty}</td>;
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

  // Every field is a column. Hiding some is remembered in this browser.
  const [hidden, setHidden] = useHiddenColumns();
  const everyColumn = useMemo(() => allColumns(meta.customFields), [meta.customFields]);
  const columns = useMemo(() => visibleColumns(everyColumn, hidden), [everyColumn, hidden]);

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

  const onSort = (k: SortKey) => { if (k === sort) setDir((d) => (d === 'asc' ? 'desc' : 'asc')); else { setSort(k); setDir(k === 'createdAt' || k === 'lastActivity' ? 'desc' : 'asc'); } clearSelection(); };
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
        <ColumnsMenu columns={everyColumn} hidden={hidden} onChange={setHidden} />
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
            <table className={cn('w-full min-w-max border-collapse text-sm transition-opacity', loading && 'opacity-60')}>
              <caption className="sr-only">Leads</caption>
              <thead className="border-b border-line bg-canvas">
                <tr className="bg-canvas">
                  <th scope="col" className="sticky left-0 z-10 w-10 bg-inherit px-4 py-2.5"><input type="checkbox" aria-label="Select all leads on this page" checked={pageAllSelected} onChange={toggleAll} disabled={!canWrite} className="size-4 accent-[var(--color-brand-600)]" /></th>
                  {columns.map((c) => c.sort
                    ? <SortHead key={c.id} label={c.label} k={c.sort} sort={sort} dir={dir} onSort={onSort} className={cn('whitespace-nowrap', c.id === 'name' && 'sticky left-10 z-10 min-w-48 bg-inherit shadow-[1px_0_0_var(--color-line)]')} />
                    : <th key={c.id} scope="col" className="whitespace-nowrap px-4 py-2.5 text-left text-xs font-medium text-ink-3">{c.label}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {leads.map((l) => (
                  <tr key={l.id} className={cn('transition-colors', selected.has(l.id) ? 'bg-brand-50' : 'bg-surface hover:bg-canvas')}>
                    <td className="sticky left-0 z-10 bg-inherit px-4 py-3"><input type="checkbox" aria-label={`Select ${displayNameOf(l)}`} checked={selected.has(l.id)} onChange={() => toggle(l.id)} disabled={!canWrite} className="size-4 accent-[var(--color-brand-600)]" /></td>
                    {columns.map((c) => <Cell key={c.id} col={c} lead={l} members={meta.members} />)}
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
