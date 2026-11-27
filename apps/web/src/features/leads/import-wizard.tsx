'use client';

import { emailSchema, IMPORT_TARGETS, MAX_IMPORT_ROWS } from '@niansmail/shared';
import { ArrowLeft, Check, FileSpreadsheet, Upload } from 'lucide-react';
import Link from 'next/link';
import Papa from 'papaparse';
import { useMemo, useRef, useState } from 'react';
import { Button, buttonStyles } from '@/components/ui/button';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Label, Select } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { inferFieldType, keyFromHeader, mapRow, suggestMapping, TARGET_LABELS, type Target } from './csv-mapping';
import { useLeadsWorkspace } from './hooks';

type Row = Record<string, string>;
interface ImportState { id: string; processed: number; created: number; updated: number; skipped: number; invalid: number; totalRows: number; status: string; errors: { row: number; email?: string; message: string }[] }
const MAX_BYTES = 25 * 1024 * 1024;
const BATCH = 400;
const STEPS = ['Upload', 'Match columns', 'Options', 'Import'] as const;
const NEW_FIELD = '__new__';
const TYPE_NAME = { text: 'text', number: 'number', boolean: 'yes/no' } as const;

function Stepper({ step }: { step: number }) {
  return (
    <ol aria-label="Progress" className="mb-8 flex flex-wrap items-center gap-2 text-sm">
      {STEPS.map((s, i) => (
        <li key={s} aria-current={i === step ? 'step' : undefined} className="flex items-center gap-2">
          <span className={cn('flex items-center gap-2 rounded-full border px-3 py-1.5 font-medium', i === step ? 'border-brand-500 bg-brand-50 text-brand-700' : i < step ? 'border-transparent text-ink' : 'border-transparent text-ink-3')}>
            <span className={cn('grid size-5 place-items-center rounded-full text-xs', i <= step ? 'bg-brand-600 text-white' : 'bg-sunken')}>{i < step ? <Check className="size-3" aria-hidden /> : i + 1}</span>{s}
          </span>
          {i < STEPS.length - 1 && <span aria-hidden className="text-ink-3">/</span>}
        </li>
      ))}
    </ol>
  );
}

export function ImportWizard() {
  const { path, meta, reloadMeta, canWrite, canManage } = useLeadsWorkspace();
  const [step, setStep] = useState(0);
  const [filename, setFilename] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [mapping, setMapping] = useState<Record<string, Target | typeof NEW_FIELD>>({});
  const [dups, setDups] = useState<'fill_empty' | 'skip' | 'overwrite'>('fill_empty');
  const [listId, setListId] = useState('');
  const [newList, setNewList] = useState('');
  const [tagText, setTagText] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [run, setRun] = useState<{ phase: 'idle' | 'running' | 'failed' | 'done'; state?: ImportState; error?: string; nextBatch: number; importId?: string }>({ phase: 'idle', nextBatch: 0 });
  const cancelled = useRef(false);

  const onFile = (file: File | undefined) => {
    if (!file) return;
    setParseError(null);
    if (file.size > MAX_BYTES) { setParseError(`That file is ${(file.size / 1048576).toFixed(1)} MB. The limit is 25 MB. Split it into smaller files.`); return; }
    if (!/\.(csv|txt|tsv)$/i.test(file.name) && !file.type.includes('csv')) { setParseError('Choose a CSV file. In Excel or Sheets, use Save as, then CSV.'); return; }
    setParsing(true);
    Papa.parse<Row>(file, {
      header: true, skipEmptyLines: 'greedy', transformHeader: (h) => h.replace(/^﻿/, '').trim(),
      complete: (res) => {
        setParsing(false);
        const hs = (res.meta.fields ?? []).filter(Boolean);
        if (hs.length === 0 || res.data.length === 0) { setParseError('That file has no rows. Check that the first row holds the column names.'); return; }
        if (res.data.length > MAX_IMPORT_ROWS) { setParseError(`That file has ${res.data.length.toLocaleString('en-US')} rows. Import up to ${MAX_IMPORT_ROWS.toLocaleString('en-US')} at a time.`); return; }
        setFilename(file.name); setHeaders(hs); setRows(res.data);
        setMapping(suggestMapping(hs, meta.customFields));
        setStep(1);
      },
      error: () => { setParsing(false); setParseError('We could not read that file. Make sure it is a plain CSV.'); },
    });
  };

  const usedTargets = new Set(Object.values(mapping).filter((t) => t !== 'ignore' && t !== NEW_FIELD));
  const emailCol = Object.entries(mapping).find(([, t]) => t === 'email')?.[0];
  const sampleOf = (h: string) => rows.slice(0, 40).map((r) => (r[h] ?? '').trim()).filter(Boolean).slice(0, 3);
  const inferred = useMemo(() => Object.fromEntries(headers.map((h) => [h, inferFieldType(rows.map((r) => r[h] ?? ''))])), [headers, rows]);
  const validEmails = useMemo(() => (emailCol ? rows.filter((r) => emailSchema.safeParse((r[emailCol] ?? '').trim()).success).length : 0), [rows, emailCol]);

  const resolveMapping = async (): Promise<Record<string, Target>> => {
    const out: Record<string, Target> = {};
    for (const [h, t] of Object.entries(mapping)) {
      if (t === NEW_FIELD) {
        const key = keyFromHeader(h);
        const existing = meta.customFields.find((c) => c.key === key);
        if (!existing) await api(path('/custom-fields'), { body: { key, label: h.slice(0, 60), type: inferred[h] ?? 'text' } });
        out[h] = `custom.${key}`;
      } else out[h] = t;
    }
    return out;
  };

  const start = async (resume = false) => {
    cancelled.current = false;
    setRun((r) => ({ ...r, phase: 'running', error: undefined }));
    try {
      let importId = run.importId;
      let next = resume ? run.nextBatch : 0;
      const finalMapping = await resolveMapping();
      let lid = listId;
      if (!resume && lid === '__new__' && newList.trim()) lid = (await api<{ id: string }>(path('/lists'), { body: { name: newList.trim() } })).id;
      if (!importId) {
        const tags = tagText.split(',').map((t) => t.trim()).filter(Boolean);
        const created = await api<ImportState>(path('/imports'), { body: { filename, totalRows: rows.length, duplicates: dups, tags, ...(lid && lid !== '__new__' ? { listId: lid } : {}) } });
        importId = created.id;
      }
      setRun((r) => ({ ...r, importId }));
      let state: ImportState | undefined;
      for (let i = next * BATCH; i < rows.length; i += BATCH, next++) {
        if (cancelled.current) return;
        const batch = rows.slice(i, i + BATCH).map((r) => mapRow(r, finalMapping));
        state = await api<ImportState>(path(`/imports/${importId}/batches`), { body: { batchIndex: next, rows: batch } });
        setRun({ phase: 'running', state, nextBatch: next + 1, importId });
      }
      state = await api<ImportState>(path(`/imports/${importId}/complete`), { body: {} });
      setRun({ phase: 'done', state, nextBatch: next, importId });
      reloadMeta();
    } catch (e) {
      setRun((r) => ({ ...r, phase: 'failed', error: e instanceof ApiError ? e.message : 'The import was interrupted. Try again.' }));
    }
  };

  if (!canWrite) return <Card className="p-8 text-center"><p className="font-display t-h5">You can’t import leads</p><p className="mt-1 text-ink-2">Your role can view leads but not change them. Ask an admin for the member role.</p></Card>;

  const percent = run.state ? Math.round((run.state.processed / Math.max(1, run.state.totalRows)) * 100) : 0;
  const template = () => {
    const blob = new Blob(['email,firstName,lastName,company,jobTitle,phone,country,tags\nada@example.com,Ada,Lovelace,Acme,CTO,+1 555 0100,US,"vip;saas"\n'], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'leads-template.csv'; a.click(); URL.revokeObjectURL(a.href);
  };

  return (
    <div className="max-w-3xl">
      <Link href="/leads" className="mb-4 inline-flex items-center gap-1.5 text-sm text-ink-2 hover:text-ink"><ArrowLeft className="size-4" aria-hidden />Leads</Link>
      <h1 className="font-display t-h4 mb-1">Import leads</h1>
      <p className="mb-7 text-ink-2">Upload a CSV, tell us what each column is, and we add the leads. Existing leads are never overwritten unless you choose that.</p>
      <Stepper step={step} />

      {step === 0 && (
        <Card className="p-6">
          <div
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); onFile(e.dataTransfer.files[0]); }}
            className={cn('grid place-items-center gap-3 rounded-xl border-2 border-dashed px-6 py-14 text-center transition-colors', dragging ? 'border-brand-500 bg-brand-50' : 'border-line-strong')}>
            <span className="grid size-12 place-items-center rounded-xl bg-brand-50 text-brand-700"><Upload className="size-6" aria-hidden /></span>
            <div>
              <p className="font-medium">Drop a CSV file here</p>
              <p className="mt-1 text-sm text-ink-2">or choose one from your computer. Up to 25 MB and {MAX_IMPORT_ROWS.toLocaleString('en-US')} rows.</p>
            </div>
            <label className={cn(buttonStyles({ variant: 'primary' }), 'cursor-pointer')}>
              {parsing ? 'Reading file…' : 'Choose file'}
              <input type="file" accept=".csv,.tsv,.txt,text/csv" className="sr-only" aria-label="CSV file" disabled={parsing} onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
          </div>
          {parseError && <p role="alert" className="mt-4 rounded-lg border border-danger/30 bg-danger-bg p-3 text-sm text-danger">{parseError}</p>}
          <p className="mt-4 text-sm text-ink-2">First row should be the column names. Only an email column is required. <button type="button" className="font-medium text-brand-700 underline underline-offset-2" onClick={template}>Download a template</button></p>
        </Card>
      )}

      {step === 1 && (
        <Card>
          <CardHeader><div><CardTitle>Match your columns</CardTitle><p className="mt-0.5 flex items-center gap-1.5 text-sm text-ink-2"><FileSpreadsheet className="size-4" aria-hidden />{filename} · {rows.length.toLocaleString('en-US')} rows</p></div></CardHeader>
          <div className="overflow-x-auto border-t border-line">
            <table className="w-full min-w-[620px] text-sm">
              <caption className="sr-only">Match each CSV column to a lead field</caption>
              <thead className="bg-canvas text-left text-xs font-medium text-ink-3"><tr><th scope="col" className="px-5 py-2.5">Column in your file</th><th scope="col" className="px-5 py-2.5">Examples</th><th scope="col" className="px-5 py-2.5">Import as</th></tr></thead>
              <tbody className="divide-y divide-line">
                {headers.map((h) => (
                  <tr key={h}>
                    <td className="px-5 py-3 font-medium">{h}</td>
                    <td className="max-w-56 truncate px-5 py-3 text-ink-2">{sampleOf(h).join(', ') || <span className="text-ink-3">empty</span>}</td>
                    <td className="px-5 py-3">
                      <Select aria-label={`Import ${h} as`} className="w-52" value={mapping[h] ?? 'ignore'} onChange={(e) => setMapping((m) => ({ ...m, [h]: e.target.value as Target }))}>
                        <option value="ignore">Don’t import</option>
                        <optgroup label="Lead fields">{IMPORT_TARGETS.map((t) => <option key={t} value={t} disabled={usedTargets.has(t) && mapping[h] !== t}>{TARGET_LABELS[t]}</option>)}</optgroup>
                        {meta.customFields.length > 0 && <optgroup label="Custom fields">{meta.customFields.map((c) => <option key={c.key} value={`custom.${c.key}`} disabled={usedTargets.has(`custom.${c.key}`) && mapping[h] !== `custom.${c.key}`}>{c.label}</option>)}</optgroup>}
                        {canManage && <optgroup label="New"><option value={NEW_FIELD}>Create custom field “{h.slice(0, 20)}” ({TYPE_NAME[inferred[h] ?? 'text']})</option></optgroup>}
                      </Select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid gap-3 border-t border-line px-5 py-4">
            {!emailCol
              ? <p role="alert" className="text-sm text-danger">Choose which column holds the email address. Every lead needs one.</p>
              : <p className="text-sm text-ink-2"><span className="font-medium text-ink">{validEmails.toLocaleString('en-US')}</span> of {rows.length.toLocaleString('en-US')} rows have a valid email.{validEmails < rows.length && ` The other ${(rows.length - validEmails).toLocaleString('en-US')} will be reported and skipped.`}</p>}
            <div className="flex justify-between">
              <Button variant="secondary" onClick={() => { setStep(0); setRows([]); }}>Choose another file</Button>
              <Button onClick={() => setStep(2)} disabled={!emailCol || validEmails === 0}>Continue</Button>
            </div>
          </div>
        </Card>
      )}

      {step === 2 && (
        <Card>
          <CardHeader><CardTitle>Options</CardTitle></CardHeader>
          <div className="grid gap-6 px-5 pb-5">
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">If a lead already exists</legend>
              {([['fill_empty', 'Fill in blanks only', 'Keeps what you already have and only adds missing details. Recommended.'], ['skip', 'Skip them', 'Leaves existing leads exactly as they are.'], ['overwrite', 'Overwrite with this file', 'Replaces existing values with the ones in your file.']] as const).map(([v, t, d]) => (
                <label key={v} className={cn('flex cursor-pointer gap-3 rounded-xl border px-4 py-3', dups === v ? 'border-brand-500 bg-brand-50' : 'border-line-strong')}>
                  <input type="radio" name="dups" value={v} checked={dups === v} onChange={() => setDups(v)} className="mt-1 accent-[var(--color-brand-600)]" />
                  <span><span className="block font-medium">{t}</span><span className="block text-sm text-ink-2">{d}</span></span>
                </label>
              ))}
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="imp-list">Add to a list</Label>
                <Select id="imp-list" value={listId} onChange={(e) => setListId(e.target.value)}><option value="">Don’t add to a list</option>{meta.lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}<option value="__new__">New list…</option></Select>
                {listId === '__new__' && <Input aria-label="New list name" className="mt-2" placeholder="List name" value={newList} onChange={(e) => setNewList(e.target.value)} />}
              </div>
              <div>
                <Label htmlFor="imp-tags">Tag every imported lead</Label>
                <Input id="imp-tags" placeholder="e.g. webinar-nov" value={tagText} onChange={(e) => setTagText(e.target.value)} />
                <p className="mt-1.5 text-xs text-ink-3">Separate tags with commas.</p>
              </div>
            </div>
            <div className="flex justify-between border-t border-line pt-4">
              <Button variant="secondary" onClick={() => setStep(1)}>Back</Button>
              <Button onClick={() => { setStep(3); void start(); }} disabled={listId === '__new__' && !newList.trim()}>Import {validEmails.toLocaleString('en-US')} leads</Button>
            </div>
          </div>
        </Card>
      )}

      {step === 3 && (
        <Card className="p-6">
          {run.phase !== 'done' ? (
            <div role="status" aria-live="polite">
              <p className="font-medium">{run.phase === 'failed' ? 'The import stopped' : 'Importing…'}</p>
              <p className="mt-1 text-sm text-ink-2">{run.state ? `${run.state.processed.toLocaleString('en-US')} of ${run.state.totalRows.toLocaleString('en-US')} rows done` : 'Getting started'}. Keep this page open.</p>
              <div className="mt-4 h-2 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><div className="h-full rounded-full bg-brand-600 transition-[width] duration-300" style={{ width: `${percent}%` }} /></div>
              {run.phase === 'failed' && (
                <div className="mt-4 grid gap-3 rounded-lg border border-danger/30 bg-danger-bg p-4 text-sm text-danger">
                  <p>{run.error}</p>
                  <p>Rows already imported are saved. Resuming continues where it stopped, without duplicates.</p>
                  <div className="flex gap-2"><Button size="sm" onClick={() => void start(true)}>Resume import</Button><Link href="/leads" className={buttonStyles({ variant: 'secondary', size: 'sm' })}>Go to leads</Link></div>
                </div>
              )}
            </div>
          ) : (
            <div role="status">
              <div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-full bg-ok-bg text-ok"><Check className="size-5" aria-hidden /></span><div><p className="font-display t-h5">Import finished</p><p className="text-sm text-ink-2">{filename}</p></div></div>
              <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[['Added', run.state!.created], ['Updated', run.state!.updated], ['Skipped', run.state!.skipped], ['Not imported', run.state!.invalid]].map(([k, n]) => (
                  <div key={k as string} className="rounded-xl bg-canvas p-3"><dd className="font-display text-3xl leading-none tabular-nums">{(n as number).toLocaleString('en-US')}</dd><dt className="mt-1 text-sm text-ink-2">{k}</dt></div>
                ))}
              </dl>
              {run.state!.errors.length > 0 && (
                <div className="mt-6">
                  <p className="mb-2 text-sm font-medium">Rows that need a look <span className="font-normal text-ink-3">(first {run.state!.errors.length})</span></p>
                  <div className="max-h-64 overflow-auto rounded-lg border border-line">
                    <table className="w-full text-sm"><thead className="sticky top-0 bg-canvas text-left text-xs text-ink-3"><tr><th scope="col" className="px-3 py-2">Row</th><th scope="col" className="px-3 py-2">Email</th><th scope="col" className="px-3 py-2">What happened</th></tr></thead>
                      <tbody className="divide-y divide-line">{run.state!.errors.map((e, i) => <tr key={i}><td className="px-3 py-2 tabular-nums">{e.row}</td><td className="px-3 py-2 text-ink-2">{e.email ?? ''}</td><td className="px-3 py-2">{e.message}</td></tr>)}</tbody></table>
                  </div>
                  <p className="mt-2 text-xs text-ink-3">Row numbers match your file, counting the header as row 1.</p>
                </div>
              )}
              <div className="mt-6 flex flex-wrap gap-2">
                <Link href={listId && listId !== '__new__' ? `/leads?listId=${listId}` : '/leads'} className={buttonStyles({})}>View leads</Link>
                <Button variant="secondary" onClick={() => { setStep(0); setRows([]); setHeaders([]); setRun({ phase: 'idle', nextBatch: 0 }); }}>Import another file</Button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
