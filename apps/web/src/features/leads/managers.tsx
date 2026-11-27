'use client';

import { customFieldSchema, type Condition } from '@niansmail/shared';
import { Filter, ListChecks, Pencil, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { z } from 'zod';
import { Badge } from '@/components/ui/badge';
import { Button, buttonStyles } from '@/components/ui/button';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Label, Select } from '@/components/ui/field';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { useForm } from '@/features/auth/forms';
import { api, ApiError } from '@/lib/api';
import { describe, fromCondition, toCondition, type CustomFieldDef } from './filter-model';
import { useLeadsWorkspace } from './hooks';

const nameSchema = z.object({ name: z.string().trim().min(1, 'Enter a name.').max(80, 'Use 80 characters or fewer.') });

function useAction() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, then?: () => void) => {
    setBusy(true); setError(null);
    try { await fn(); then?.(); } catch (e) { setError(e instanceof ApiError ? e.message : 'Something went wrong. Try again.'); } finally { setBusy(false); }
  };
  return { error, busy, run, setError };
}

function RenameInline({ initial, onSave, onCancel }: { initial: string; onSave: (name: string) => Promise<void>; onCancel: () => void }) {
  const [v, setV] = useState(initial);
  return (
    <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (v.trim()) void onSave(v.trim()); }}>
      <Input aria-label="New name" value={v} onChange={(e) => setV(e.target.value)} className="h-8 max-w-56" autoFocus onKeyDown={(e) => e.key === 'Escape' && onCancel()} />
      <Button type="submit" size="sm" disabled={!v.trim() || v.trim() === initial}>Save</Button>
      <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
    </form>
  );
}

export function ListsManager() {
  const { path, meta, reloadMeta, canWrite } = useLeadsWorkspace();
  const f = useForm(nameSchema, { name: '' });
  const act = useAction();
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <div className="grid gap-5">
      {canWrite && (
        <Card className="p-5">
          <form noValidate className="flex flex-wrap items-start gap-3" onSubmit={f.submit(async (v, h) => {
            try { await api(path('/lists'), { body: { name: v.name } }); f.reset(); reloadMeta(); } catch (e) { if (e instanceof ApiError && e.status === 409) h.fieldError('name', e.message); else throw e; }
          })}>
            <div className="min-w-60 flex-1 max-w-sm"><FormField label="New list" placeholder="e.g. Webinar attendees" value={f.values.name!} onChange={f.set('name')} onBlur={f.blur('name')} error={f.err('name')} /></div>
            <Button type="submit" className="mt-[26px]" disabled={f.submitting}>Create list</Button>
          </form>
          <p className="mt-3 text-xs text-ink-3">A list is a fixed group of leads you choose, like “Q4 targets”. For a group that updates itself, save a segment instead.</p>
        </Card>
      )}
      {act.error && <p role="alert" className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger">{act.error}</p>}
      <Card className="overflow-hidden">
        {meta.lists.length === 0 ? (
          <EmptyState icon={ListChecks} title="No lists yet" description="Create a list, then add leads to it from the Leads tab or while importing a CSV." />
        ) : (
          <ul className="divide-y divide-line">
            {meta.lists.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                <span className="min-w-0 flex-1">
                  {editing === l.id
                    ? <RenameInline initial={l.name} onCancel={() => setEditing(null)} onSave={(name) => act.run(() => api(path(`/lists/${l.id}`), { method: 'PATCH', body: { name } }), () => { setEditing(null); reloadMeta(); })} />
                    : <><span className="block font-medium">{l.name}</span><span className="text-sm text-ink-2">{l.count.toLocaleString('en-US')} {l.count === 1 ? 'lead' : 'leads'}</span></>}
                </span>
                <Link href={`/leads?listId=${l.id}`} className={buttonStyles({ variant: 'secondary', size: 'sm' })}>View leads</Link>
                {canWrite && editing !== l.id && <Button variant="ghost" size="sm" aria-label={`Rename ${l.name}`} onClick={() => setEditing(l.id)}><Pencil className="size-4" /></Button>}
                {canWrite && <Button variant="ghost" size="sm" aria-label={`Delete ${l.name}`} disabled={act.busy} onClick={() => { if (window.confirm(`Delete the list “${l.name}”? The leads in it are not deleted.`)) void act.run(() => api(path(`/lists/${l.id}`), { method: 'DELETE' }), reloadMeta); }}><Trash2 className="size-4" /></Button>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export function SegmentsManager() {
  const { path, meta, reloadMeta, canWrite } = useLeadsWorkspace();
  const act = useAction();
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <div className="grid gap-5">
      <p className="max-w-2xl text-sm text-ink-2">A segment is a saved filter. It updates itself as leads change, so it always shows who matches right now. Build one with <span className="font-medium text-ink">Filters</span> on the Leads tab, then choose “Save as segment”.</p>
      {act.error && <p role="alert" className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger">{act.error}</p>}
      <Card className="overflow-hidden">
        {meta.segments.length === 0 ? (
          <EmptyState icon={Filter} title="No segments yet" description="Filter your leads on the Leads tab, then save the filter as a segment to reuse it as a campaign audience."
            action={<Link href="/leads" className={buttonStyles({ size: 'sm' })}>Go to leads</Link>} />
        ) : (
          <ul className="divide-y divide-line">
            {meta.segments.map((s) => {
              const cond = toCondition(fromCondition(s.filter as Condition));
              return (
                <li key={s.id} className="flex flex-wrap items-start gap-3 px-5 py-4">
                  <span className="min-w-0 flex-1">
                    {editing === s.id
                      ? <RenameInline initial={s.name} onCancel={() => setEditing(null)} onSave={(name) => act.run(() => api(path(`/segments/${s.id}`), { method: 'PATCH', body: { name, filter: s.filter } }), () => { setEditing(null); reloadMeta(); })} />
                      : <span className="flex items-center gap-2 font-medium">{s.name}<Badge>{s.count.toLocaleString('en-US')} {s.count === 1 ? 'lead' : 'leads'}</Badge></span>}
                    <span className="mt-1 block text-sm text-ink-2">{describe(cond, meta.customFields as CustomFieldDef[])}</span>
                  </span>
                  <Link href={`/leads?segmentId=${s.id}`} className={buttonStyles({ variant: 'secondary', size: 'sm' })}>View leads</Link>
                  {canWrite && editing !== s.id && <Button variant="ghost" size="sm" aria-label={`Rename ${s.name}`} onClick={() => setEditing(s.id)}><Pencil className="size-4" /></Button>}
                  {canWrite && <Button variant="ghost" size="sm" aria-label={`Delete ${s.name}`} disabled={act.busy} onClick={() => { if (window.confirm(`Delete the segment “${s.name}”? The leads themselves are not affected.`)) void act.run(() => api(path(`/segments/${s.id}`), { method: 'DELETE' }), reloadMeta); }}><Trash2 className="size-4" /></Button>}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}

const TYPE_LABEL = { text: 'Text', number: 'Number', date: 'Date', boolean: 'Yes / No' } as const;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^[^a-z]+/, '').slice(0, 40);

export function CustomFieldsManager() {
  const { path, meta, reloadMeta, canManage } = useLeadsWorkspace();
  const f = useForm(customFieldSchema.pick({ label: true, key: true }), { label: '', key: '' });
  const [type, setType] = useState<keyof typeof TYPE_LABEL>('text');
  const [keyEdited, setKeyEdited] = useState(false);
  const act = useAction();
  return (
    <div className="grid max-w-3xl gap-5">
      <p className="text-sm text-ink-2">Custom fields hold details that are specific to your business, like plan, seats or renewal date. Once a field exists you can fill it in on a lead, map a CSV column to it, and filter by it.</p>
      {canManage ? (
        <Card className="p-5">
          <form noValidate className="grid items-start gap-3 sm:grid-cols-[1fr_1fr_150px_auto]" onSubmit={f.submit(async (v, h) => {
            try { await api(path('/custom-fields'), { body: { key: v.key, label: v.label, type } }); f.reset(); setKeyEdited(false); setType('text'); reloadMeta(); } catch (e) { if (e instanceof ApiError && e.status === 409) h.fieldError('key', e.message); else throw e; }
          })}>
            <FormField label="Label" placeholder="Annual revenue" value={f.values.label!} onChange={(e) => f.patch(keyEdited ? { label: e.target.value } : { label: e.target.value, key: slug(e.target.value) })} onBlur={f.blur('label')} error={f.err('label')} />
            <FormField label="Key" hint="Used in imports and filters." value={f.values.key!} onChange={(e) => { setKeyEdited(true); f.set('key')(e); }} onBlur={f.blur('key')} error={f.err('key')} />
            <div><Label htmlFor="cf-type">Type</Label><Select id="cf-type" value={type} onChange={(e) => setType(e.target.value as keyof typeof TYPE_LABEL)}>{Object.entries(TYPE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></div>
            <Button type="submit" className="sm:mt-[26px]" disabled={f.submitting}>Add field</Button>
          </form>
          {f.formError && <p role="alert" className="mt-3 text-sm text-danger">{f.formError}</p>}
        </Card>
      ) : <p className="rounded-lg bg-canvas px-4 py-3 text-sm text-ink-2">Only owners and admins can add or remove custom fields.</p>}
      {act.error && <p role="alert" className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger">{act.error}</p>}
      <Card className="overflow-hidden">
        <CardHeader><CardTitle>Fields <span className="font-normal text-ink-3">({meta.customFields.length})</span></CardTitle></CardHeader>
        {meta.customFields.length === 0
          ? <p className="border-t border-line px-5 py-6 text-sm text-ink-2">No custom fields yet.</p>
          : <ul className="divide-y divide-line border-t border-line">{meta.customFields.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                <span className="min-w-0 flex-1"><span className="block font-medium">{c.label}</span><span className="text-sm text-ink-2">{c.key}</span></span>
                <Badge>{TYPE_LABEL[c.type as keyof typeof TYPE_LABEL]}</Badge>
                {canManage && <Button variant="ghost" size="sm" aria-label={`Delete ${c.label}`} disabled={act.busy} onClick={() => { if (window.confirm(`Delete “${c.label}”? The values stored on every lead for this field are removed too. This cannot be undone.`)) void act.run(() => api(path(`/custom-fields/${c.key}`), { method: 'DELETE' }), reloadMeta); }}><Trash2 className="size-4" /></Button>}
              </li>))}</ul>}
      </Card>
    </div>
  );
}
