'use client';

import { LEAD_STATUSES, STATUS_LABELS } from '@niansmail/shared';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import type { Meta } from './hooks';

type Action =
  | { type: 'add_tags'; tags: string[] } | { type: 'remove_tags'; tags: string[] } | { type: 'set_status'; status: string }
  | { type: 'add_to_list'; listId: string } | { type: 'assign_owner'; ownerId: string | null } | { type: 'delete' };

export function BulkBar({ count, selection, meta, path, onDone, onError, segmentActive }: {
  count: number; selection: object; meta: Meta; path: (p: string) => string; onDone: (message: string) => void; onError: (m: string | null) => void; segmentActive: boolean;
}) {
  const [tag, setTag] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (action: Action, done: (n: number) => string) => {
    setBusy(true); onError(null);
    try {
      const r = await api<{ affected: number }>(path('/leads/bulk'), { body: { selection, action } });
      onDone(done(r.affected));
    } catch (e) { onError(e instanceof ApiError ? e.message : 'Something went wrong. Try again.'); }
    finally { setBusy(false); }
  };
  const n = (c: number) => `${c.toLocaleString('en-US')} ${c === 1 ? 'lead' : 'leads'}`;
  return (
    <div role="region" aria-label="Bulk actions" className="pop-in sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-lg border border-brand-500/40 bg-surface px-3 py-2.5 shadow-pop">
      <span className="mr-1 text-sm font-medium">{count.toLocaleString('en-US')} selected</span>
      <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); const t = tag.trim(); if (t) { void run({ type: 'add_tags', tags: [t] }, (c) => `Tagged ${n(c)} “${t}”.`); setTag(''); } }}>
        <Input aria-label="Tag to add" list="bulk-tags" placeholder="Add tag…" className="h-8 w-36" value={tag} onChange={(e) => setTag(e.target.value)} />
        <datalist id="bulk-tags">{meta.tags.map((t) => <option key={t.id} value={t.name} />)}</datalist>
        <Button type="submit" size="sm" variant="secondary" disabled={busy || !tag.trim()}>Add</Button>
      </form>
      <Select aria-label="Set status" className="h-8 w-40 py-0" value="" disabled={busy} onChange={(e) => { const status = e.target.value as keyof typeof STATUS_LABELS; if (status) void run({ type: 'set_status', status }, (c) => `Marked ${n(c)} as ${STATUS_LABELS[status]}.`); }}>
        <option value="">Set status…</option>{LEAD_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
      </Select>
      <Select aria-label="Add to list" className="h-8 w-40 py-0" value="" disabled={busy || meta.lists.length === 0} onChange={(e) => { const l = meta.lists.find((x) => x.id === e.target.value); if (l) void run({ type: 'add_to_list', listId: l.id }, (c) => `Added ${n(c)} to “${l.name}”.`); }}>
        <option value="">{meta.lists.length ? 'Add to list…' : 'No lists yet'}</option>{meta.lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
      </Select>
      <Select aria-label="Assign owner" className="h-8 w-40 py-0" value="" disabled={busy} onChange={(e) => { const m = meta.members.find((x) => x.userId === e.target.value); if (m) void run({ type: 'assign_owner', ownerId: m.userId }, (c) => `Assigned ${n(c)} to ${m.name}.`); }}>
        <option value="">Assign owner…</option>{meta.members.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
      </Select>
      <Button variant="ghost" size="sm" className="ml-auto text-danger hover:bg-danger-bg hover:text-danger" disabled={busy}
        onClick={() => { if (window.confirm(`Delete ${n(count)}? They disappear from every list and segment. You can add the same emails again later.`)) void run({ type: 'delete' }, (c) => `Deleted ${n(c)}.`); }}><Trash2 className="size-4" aria-hidden />Delete</Button>
      {segmentActive && <p className="w-full text-xs text-ink-3">Selecting every lead in a segment is not available yet. Select leads on the page, or use a filter instead.</p>}
    </div>
  );
}
