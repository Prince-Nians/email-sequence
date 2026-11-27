'use client';

import { LEAD_STATUSES, STATUS_LABELS, type LeadStatus } from '@niansmail/shared';
import { ArrowLeft, Check, Plus, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Label, Select, Textarea } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError } from '@/lib/api';
import { describeActivity, displayName, fmtDate, fmtDateTime, STATUS_TONE, statusLabel, type LeadDto } from './format';
import { useLeadsWorkspace, useRemote, type Meta } from './hooks';

interface Detail {
  lead: LeadDto;
  lists: { id: string; name: string }[];
  owner: { id: string; name: string } | null;
  notes: { id: string; body: string; author: string | null; createdAt: string }[];
  activity: { id: string; type: string; data: unknown; actor: string | null; createdAt: string }[];
}

const FIELDS: { key: keyof LeadDto; label: string; type?: string }[] = [
  { key: 'firstName', label: 'First name' }, { key: 'lastName', label: 'Last name' }, { key: 'company', label: 'Company' }, { key: 'jobTitle', label: 'Job title' },
  { key: 'phone', label: 'Phone', type: 'tel' }, { key: 'website', label: 'Website' }, { key: 'linkedinUrl', label: 'LinkedIn URL' }, { key: 'country', label: 'Country' },
  { key: 'location', label: 'Location' }, { key: 'industry', label: 'Industry' }, { key: 'companySize', label: 'Company size' }, { key: 'source', label: 'Source' },
];

function Details({ detail, meta, path, canWrite, onSaved }: { detail: Detail; meta: Meta; path: (p: string) => string; canWrite: boolean; onSaved: () => void }) {
  const { lead } = detail;
  const initial = () => ({
    email: lead.email, status: lead.status as string, ownerId: lead.ownerId ?? '',
    ...Object.fromEntries(FIELDS.map((f) => [f.key, (lead[f.key] as string | null) ?? ''])),
    ...Object.fromEntries(meta.customFields.map((c) => [`custom.${c.key}`, lead.custom[c.key] === undefined || lead.custom[c.key] === null ? '' : c.type === 'date' ? String(lead.custom[c.key]).slice(0, 10) : String(lead.custom[c.key])])),
  } as Record<string, string>);
  const [v, setV] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const dirty = JSON.stringify(v) !== JSON.stringify(initial());
  const set = (k: string, val: string) => { setV((p) => ({ ...p, [k]: val })); setSaved(false); };

  const save = async () => {
    setSaving(true); setError(null); setFieldErrors({});
    const custom = Object.fromEntries(meta.customFields.map((c) => [c.key, v[`custom.${c.key}`] === '' ? null : v[`custom.${c.key}`]]));
    try {
      await api(path(`/leads/${lead.id}`), { method: 'PATCH', body: { email: v.email, status: v.status, ownerId: v.ownerId || null, ...Object.fromEntries(FIELDS.map((f) => [f.key, v[f.key]])), custom } });
      setSaved(true); onSaved();
    } catch (e) {
      if (e instanceof ApiError) { setFieldErrors(e.fields); setError(Object.keys(e.fields).length ? 'Fix the highlighted fields.' : e.message); } else setError('Something went wrong. Try again.');
    } finally { setSaving(false); }
  };

  const field = (k: string, label: string, type = 'text') => (
    <div key={k}>
      <Label htmlFor={`f-${k}`}>{label}</Label>
      <Input id={`f-${k}`} type={type} value={v[k] ?? ''} disabled={!canWrite} aria-invalid={fieldErrors[k] ? true : undefined} onChange={(e) => set(k, e.target.value)} />
      {fieldErrors[k] && <p className="mt-1 text-xs text-danger">{fieldErrors[k]}</p>}
    </div>
  );

  return (
    <Card>
      <CardHeader><CardTitle>Details</CardTitle></CardHeader>
      <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
        <div className="sm:col-span-2">{field('email', 'Email', 'email')}</div>
        <div>
          <Label htmlFor="f-status">Status</Label>
          <Select id="f-status" value={v.status} disabled={!canWrite} onChange={(e) => set('status', e.target.value)}>{LEAD_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}</Select>
        </div>
        <div>
          <Label htmlFor="f-owner">Owner</Label>
          <Select id="f-owner" value={v.ownerId} disabled={!canWrite} onChange={(e) => set('ownerId', e.target.value)}><option value="">Unassigned</option>{meta.members.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}</Select>
        </div>
        {FIELDS.map((f) => field(f.key as string, f.label, f.type))}
        {meta.customFields.length > 0 && <p className="sm:col-span-2 mt-2 border-t border-line pt-4 text-sm font-medium">Custom fields</p>}
        {meta.customFields.map((c) => c.type === 'boolean'
          ? <div key={c.key}><Label htmlFor={`f-c-${c.key}`}>{c.label}</Label><Select id={`f-c-${c.key}`} value={v[`custom.${c.key}`]} disabled={!canWrite} onChange={(e) => set(`custom.${c.key}`, e.target.value)}><option value="">Not set</option><option value="true">Yes</option><option value="false">No</option></Select></div>
          : field(`custom.${c.key}`, c.label, c.type === 'number' ? 'number' : c.type === 'date' ? 'date' : 'text'))}
      </div>
      {canWrite && (
        <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-4">
          <Button onClick={save} disabled={!dirty || saving}>{saving ? 'Saving…' : 'Save changes'}</Button>
          {dirty && <Button variant="ghost" onClick={() => { setV(initial()); setFieldErrors({}); setError(null); }}>Discard</Button>}
          {saved && !dirty && <span role="status" className="inline-flex items-center gap-1.5 text-sm text-ok"><Check className="size-4" aria-hidden />Saved</span>}
          {error && <span role="alert" className="text-sm text-danger">{error}</span>}
        </div>
      )}
    </Card>
  );
}

function Tags({ lead, meta, path, canWrite, onChanged }: { lead: LeadDto; meta: Meta; path: (p: string) => string; canWrite: boolean; onChanged: () => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const put = async (tags: string[]) => { setError(null); try { await api(path(`/leads/${lead.id}/tags`), { method: 'PUT', body: { tags } }); onChanged(); } catch (e) { setError(e instanceof ApiError ? e.message : 'Something went wrong.'); } };
  return (
    <Card>
      <CardHeader><CardTitle>Tags</CardTitle></CardHeader>
      <div className="grid gap-3 px-5 pb-5">
        <div className="flex flex-wrap gap-1.5">
          {lead.tags.length === 0 && <span className="text-sm text-ink-3">No tags yet.</span>}
          {lead.tags.map((t) => (
            <span key={t} className="inline-flex items-center gap-1 rounded-full bg-sunken py-1 pl-2.5 pr-1 text-sm">{t}
              {canWrite && <button type="button" aria-label={`Remove tag ${t}`} className="grid size-5 place-items-center rounded-full hover:bg-line" onClick={() => put(lead.tags.filter((x) => x !== t))}><X className="size-3" /></button>}
            </span>
          ))}
        </div>
        {canWrite && (
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const t = text.trim(); if (t && !lead.tags.some((x) => x.toLowerCase() === t.toLowerCase())) void put([...lead.tags, t]); setText(''); }}>
            <Input aria-label="Add a tag" list="profile-tags" placeholder="Add a tag…" value={text} onChange={(e) => setText(e.target.value)} className="max-w-xs" />
            <datalist id="profile-tags">{meta.tags.map((t) => <option key={t.id} value={t.name} />)}</datalist>
            <Button type="submit" variant="secondary" disabled={!text.trim()}><Plus className="size-4" aria-hidden />Add</Button>
          </form>
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </div>
    </Card>
  );
}

function ListsCard({ detail, meta, path, canWrite, onChanged }: { detail: Detail; meta: Meta; path: (p: string) => string; canWrite: boolean; onChanged: () => void }) {
  const inLists = new Set(detail.lists.map((l) => l.id));
  const available = meta.lists.filter((l) => !inLists.has(l.id));
  const act = async (type: 'add_to_list' | 'remove_from_list', listId: string) => { await api(path('/leads/bulk'), { body: { selection: { ids: [detail.lead.id] }, action: { type, listId } } }); onChanged(); };
  return (
    <Card>
      <CardHeader><CardTitle>Lists</CardTitle></CardHeader>
      <div className="grid gap-3 px-5 pb-5">
        <div className="flex flex-wrap gap-1.5">
          {detail.lists.length === 0 && <span className="text-sm text-ink-3">Not in any list.</span>}
          {detail.lists.map((l) => (
            <span key={l.id} className="inline-flex items-center gap-1 rounded-full bg-brand-50 py-1 pl-2.5 pr-1 text-sm text-brand-700">{l.name}
              {canWrite && <button type="button" aria-label={`Remove from ${l.name}`} className="grid size-5 place-items-center rounded-full hover:bg-brand-100" onClick={() => act('remove_from_list', l.id)}><X className="size-3" /></button>}
            </span>
          ))}
        </div>
        {canWrite && (available.length > 0
          ? <Select aria-label="Add to a list" className="max-w-xs" value="" onChange={(e) => e.target.value && act('add_to_list', e.target.value)}><option value="">Add to a list…</option>{available.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>
          : meta.lists.length === 0 && <p className="text-sm text-ink-3">Create a list on the <Link href="/leads/lists" className="underline">Lists</Link> tab first.</p>)}
      </div>
    </Card>
  );
}

function Notes({ detail, path, canWrite, onChanged }: { detail: Detail; path: (p: string) => string; canWrite: boolean; onChanged: () => void }) {
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async () => {
    setBusy(true); setError(null);
    try { await api(path(`/leads/${detail.lead.id}/notes`), { body: { body } }); setBody(''); onChanged(); } catch (e) { setError(e instanceof ApiError ? e.message : 'Something went wrong.'); } finally { setBusy(false); }
  };
  return (
    <Card>
      <CardHeader><CardTitle>Notes</CardTitle></CardHeader>
      <div className="grid gap-3 px-5 pb-5">
        {canWrite && (
          <div className="grid gap-2">
            <Textarea aria-label="New note" placeholder="Write a note about this lead…" className="min-h-20" value={body} onChange={(e) => setBody(e.target.value)} />
            <div className="flex items-center gap-3"><Button variant="secondary" size="sm" onClick={add} disabled={busy || !body.trim()}>{busy ? 'Adding…' : 'Add note'}</Button>{error && <span role="alert" className="text-sm text-danger">{error}</span>}</div>
          </div>
        )}
        {detail.notes.length === 0 ? <p className="text-sm text-ink-3">No notes yet.</p> : (
          <ul className="grid gap-3">{detail.notes.map((n) => (
            <li key={n.id} className="rounded-lg bg-canvas p-3 text-sm"><p className="whitespace-pre-wrap">{n.body}</p><p className="mt-1.5 text-xs text-ink-3">{n.author ?? 'Someone'} · {fmtDateTime(n.createdAt)}</p></li>
          ))}</ul>
        )}
      </div>
    </Card>
  );
}

export function LeadProfile({ id }: { id: string }) {
  const router = useRouter();
  const { path, meta, canWrite } = useLeadsWorkspace();
  const { data, error, loading, reload } = useRemote<Detail>(`lead:${id}`, () => api<Detail>(path(`/leads/${id}`)));
  const [deleting, setDeleting] = useState(false);

  if (!data && loading) return <div className="grid gap-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-96" /></div>;
  if (!data) return (
    <div className="rounded-lg border border-line bg-surface p-8 text-center">
      <p className="font-display t-h5">Lead not found</p>
      <p className="mt-1 text-ink-2">{error ?? 'It may have been deleted.'}</p>
      <Link href="/leads" className="mt-4 inline-block font-medium text-brand-700 underline underline-offset-2">Back to leads</Link>
    </div>
  );

  const { lead } = data;
  const remove = async () => {
    if (!window.confirm(`Delete ${displayName(lead)}? They disappear from every list and segment. You can add the same email again later.`)) return;
    setDeleting(true);
    try { await api(path(`/leads/${lead.id}`), { method: 'DELETE' }); router.replace('/leads'); router.refresh(); } catch { setDeleting(false); }
  };

  return (
    <>
      <Link href="/leads" className="mb-4 inline-flex items-center gap-1.5 text-sm text-ink-2 hover:text-ink"><ArrowLeft className="size-4" aria-hidden />Leads</Link>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <span className="grid size-14 place-items-center rounded-full bg-brand-50 font-display text-2xl text-brand-700">{displayName(lead).charAt(0).toUpperCase()}</span>
          <div>
            <h1 className="font-display t-h4 break-words">{displayName(lead)}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-ink-2">{lead.email}<Badge tone={STATUS_TONE[lead.status as LeadStatus]}>{statusLabel(lead.status as LeadStatus)}</Badge></p>
          </div>
        </div>
        {canWrite && <Button variant="ghost" className="text-danger hover:bg-danger-bg hover:text-danger" onClick={remove} disabled={deleting}><Trash2 className="size-4" aria-hidden />Delete lead</Button>}
      </header>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="grid gap-6">
          <Details key={lead.updatedAt} detail={data} meta={meta} path={path} canWrite={canWrite} onSaved={reload} />
          <Tags lead={lead} meta={meta} path={path} canWrite={canWrite} onChanged={reload} />
        </div>
        <div className="grid gap-6">
          <ListsCard detail={data} meta={meta} path={path} canWrite={canWrite} onChanged={reload} />
          <Notes detail={data} path={path} canWrite={canWrite} onChanged={reload} />
          <Card>
            <CardHeader><CardTitle>Activity</CardTitle></CardHeader>
            <ol className="grid gap-4 px-5 pb-5">
              {data.activity.map((a) => (
                <li key={a.id} className="relative pl-5 text-sm before:absolute before:left-0 before:top-2 before:size-2 before:rounded-full before:bg-brand-500">
                  <p>{describeActivity(a)}</p>
                  <p className="text-xs text-ink-3">{a.actor ? `${a.actor} · ` : ''}{fmtDateTime(a.createdAt)}</p>
                </li>
              ))}
              <li className="text-xs text-ink-3">Added {fmtDate(lead.createdAt)}</li>
            </ol>
          </Card>
        </div>
      </div>
    </>
  );
}
