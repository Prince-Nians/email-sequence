'use client';

import {
  renderTemplate, SAMPLE_LEAD, STARTER_SEQUENCES, STARTER_TEMPLATES, stepsFromSequence, stepsFromTemplate, TEMPLATE_CATEGORIES,
  type CampaignDto, type EmailTemplateDto, type StarterSequence, type StarterTemplate, type StepInput,
} from '@niansmail/shared';
import { FileText, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { IconTile } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { uid } from '@/features/sequence/model';
import { useTemplates } from './hooks';
import { TemplateDialog, templateNotes, type TemplateDraft } from './template-dialog';

type Tab = 'mine' | 'starters' | 'sequences';
type Preview = { name: string; subject: string; body: string; starterId?: string; id?: string };

const blank: TemplateDraft = { name: '', category: 'Cold outreach', subject: '', body: '' };
const excerpt = (body: string) => body.replace(/\s+/g, ' ').trim().slice(0, 140);

/** `intent` is set when someone arrived from "Create campaign": it says what they want to pick, and the page leads with it. */
export function TemplatesView({ intent }: { intent?: 'template' | 'sequence' }) {
  const router = useRouter();
  const { ws, path, templates, error, loading, reload, canWrite } = useTemplates();
  const [tab, setTab] = useState<Tab>(intent === 'sequence' ? 'sequences' : 'mine');
  // Someone who came to pick a template but has none saved yet is shown the starter library, once.
  const redirected = useRef(false);
  useEffect(() => {
    if (intent === 'template' && templates && templates.length === 0 && !redirected.current) { redirected.current = true; setTab('starters'); }
  }, [intent, templates]);
  const [editor, setEditor] = useState<{ id: string | null; draft: TemplateDraft } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  /** Creates a draft campaign that starts from these steps, and opens it in the editor. */
  const startCampaign = async (name: string, steps: StepInput[]) => {
    setBusy(true); setNotice(null);
    try {
      const c = await api<CampaignDto>(`/workspaces/${ws.id}/campaigns`, { body: { name, steps } });
      router.push(`/campaigns/${c.id}`);
    } catch (e) { fail(e); setBusy(false); }
  };
  const startFromTemplate = (t: { name: string; subject: string; body: string }) => void startCampaign(t.name, stepsFromTemplate(t, uid));
  const startFromSequence = (seq: StarterSequence) => void startCampaign(seq.name, stepsFromSequence(seq, uid));

  const taken = useMemo(() => new Set((templates ?? []).map((t) => t.name.toLowerCase())), [templates]);
  const fail = (e: unknown) => setNotice({ tone: 'error', text: e instanceof ApiError ? e.message : 'Something went wrong. Try again.' });

  const addStarters = async (ids: string[], label: string) => {
    setBusy(true); setNotice(null);
    try {
      const r = await api<{ added: EmailTemplateDto[]; skipped: string[] }>(path('/starters'), { body: { ids } });
      setNotice({ tone: 'ok', text: r.added.length === 0 ? 'Nothing was added: you already have templates with those names.' : `Added ${r.added.length === 1 ? `"${r.added[0]!.name}"` : `${r.added.length} templates`} to your templates${r.skipped.length ? ` (${r.skipped.length} already there, left as they are)` : ''}.` });
      reload(); setPreview(null);
      if (label === 'all' && r.added.length) setTab('mine');
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const remove = async (t: EmailTemplateDto) => {
    if (!window.confirm(`Delete "${t.name}"? Campaigns that already used it keep their own copy of the text.`)) return;
    try { await api(path(`/${t.id}`), { method: 'DELETE' }); setNotice({ tone: 'ok', text: `Deleted ${t.name}.` }); reload(); } catch (e) { fail(e); }
  };

  const grouped = useMemo(() => TEMPLATE_CATEGORIES.map((c) => ({ category: c, items: STARTER_TEMPLATES.filter((s) => s.category === c) })).filter((g) => g.items.length > 0), []);
  const tabBtn = (id: Tab, label: string) => (
    <button type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
      className={cn('-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors', tab === id ? 'border-ink text-ink' : 'border-transparent text-ink-2 hover:text-ink')}>{label}</button>
  );

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div role="tablist" aria-label="Templates" className="flex gap-1 border-b border-line">
          {tabBtn('mine', `Your templates${templates ? ` (${templates.length})` : ''}`)}
          {tabBtn('starters', `Starter library (${STARTER_TEMPLATES.length})`)}
          {tabBtn('sequences', `Ready-made sequences (${STARTER_SEQUENCES.length})`)}
        </div>
        {canWrite && <Button onClick={() => setEditor({ id: null, draft: blank })}><Plus className="size-4" aria-hidden />New template</Button>}
      </div>

      {intent && canWrite && (
        <p className="mb-4 rounded-lg border border-brand-500/30 bg-brand-50 px-3 py-2 text-sm text-brand-700">
          {intent === 'sequence' ? 'Choose a ready-made sequence and press "Use in a new campaign".' : 'Choose a template and press "Use in a new campaign".'} It opens as a draft you can change, and nothing is sent.
        </p>
      )}
      {notice && <p role={notice.tone === 'error' ? 'alert' : 'status'} className={cn('mb-4 rounded-lg border px-3 py-2 text-sm', notice.tone === 'ok' ? 'border-ok/30 bg-ok-bg text-ok' : 'border-danger/30 bg-danger-bg text-danger')}>{notice.text}</p>}

      {tab === 'mine' && (
        <>
          {loading && <Card className="p-5"><div className="grid gap-3"><Skeleton className="h-6 w-1/3" /><Skeleton className="h-16 w-full" /></div></Card>}
          {error && !templates && <Card className="p-6 text-sm"><p role="alert" className="text-danger">{error}</p><Button className="mt-3" variant="secondary" size="sm" onClick={reload}>Try again</Button></Card>}
          {templates && templates.length === 0 && (
            <Card className="flex flex-col items-center px-6 py-14 text-center">
              <IconTile icon={FileText} size="lg" />
              <h2 className="mt-5 font-display t-h5">No templates yet</h2>
              <p className="mt-1 max-w-md text-sm text-ink-2">Save the emails you use again and again, or start from the library: {STARTER_TEMPLATES.length} short, plain starting points for first emails, follow-ups, meeting requests and more.</p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <Button variant="secondary" onClick={() => setTab('starters')}>Browse the starter library</Button>
                {canWrite && <Button onClick={() => void addStarters(STARTER_TEMPLATES.map((s) => s.id), 'all')} disabled={busy}>Add all {STARTER_TEMPLATES.length} to my templates</Button>}
              </div>
            </Card>
          )}
          {templates && templates.length > 0 && (
            <ul className="grid gap-3 md:grid-cols-2">
              {templates.map((t) => {
                const notes = templateNotes(t.subject, t.body);
                return (
                  <li key={t.id} className="flex flex-col rounded-lg border border-line bg-surface p-4 shadow-card">
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 font-medium">{t.name}</p>
                      <Badge>{t.category}</Badge>
                    </div>
                    <p className="mt-1.5 truncate text-sm font-medium text-ink-2">{t.subject}</p>
                    <p className="mt-1 line-clamp-2 text-sm text-ink-3">{excerpt(t.body)}</p>
                    {notes.length > 0 && <p className="mt-2 text-xs text-warn">{notes[0]}</p>}
                    <div className="mt-3 flex flex-wrap gap-1.5 pt-1">
                      {canWrite && <Button size="sm" disabled={busy} onClick={() => startFromTemplate(t)}>Use in a new campaign</Button>}
                      <Button size="sm" variant="secondary" onClick={() => setPreview({ id: t.id, name: t.name, subject: t.subject, body: t.body })}>Preview</Button>
                      {canWrite && <Button size="sm" variant="ghost" onClick={() => setEditor({ id: t.id, draft: { name: t.name, category: t.category, subject: t.subject, body: t.body } })}>Edit</Button>}
                      {canWrite && <Button size="sm" variant="ghost" className="ml-auto text-danger hover:bg-danger-bg hover:text-danger" onClick={() => void remove(t)}>Delete</Button>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {tab === 'starters' && (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <p className="max-w-2xl text-sm text-ink-2">Short, plain starting points. Text in [square brackets] is for you to replace, and every variable has a fallback. What works depends on who you write to, so adjust them and test.</p>
            {canWrite && <Button variant="secondary" size="sm" disabled={busy} onClick={() => void addStarters(STARTER_TEMPLATES.map((s) => s.id), 'all')}>Add all to my templates</Button>}
          </div>
          <div className="grid gap-6">
            {grouped.map((g) => (
              <section key={g.category} aria-label={g.category}>
                <h2 className="mb-2 text-sm font-semibold text-ink-2">{g.category}</h2>
                <ul className="grid gap-3 md:grid-cols-2">
                  {g.items.map((s: StarterTemplate) => {
                    const have = taken.has(s.name.toLowerCase());
                    return (
                      <li key={s.id} className="flex flex-col rounded-lg border border-line bg-surface p-4 shadow-card">
                        <p className="font-medium">{s.name}</p>
                        <p className="mt-0.5 text-sm text-ink-2">{s.description}</p>
                        <p className="mt-2 truncate text-sm text-ink-3">Subject: {s.subject}</p>
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {canWrite && <Button size="sm" disabled={busy} onClick={() => startFromTemplate(s)}>Use in a new campaign</Button>}
                          <Button size="sm" variant="secondary" onClick={() => setPreview({ name: s.name, subject: s.subject, body: s.body, starterId: s.id })}>Preview</Button>
                          {canWrite && (have
                            ? <Badge className="self-center">In your templates</Badge>
                            : <Button size="sm" variant="ghost" disabled={busy} onClick={() => void addStarters([s.id], 'one')}>Add to my templates</Button>)}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}

      {tab === 'sequences' && (
        <>
          <p className="mb-4 max-w-2xl text-sm text-ink-2">A set of emails with a wait between each, ready to edit. The gaps are common starting points, not measured best settings: change any of them in the editor. Nothing is sent until you launch a campaign.</p>
          <ul className="grid gap-3 md:grid-cols-2">
            {STARTER_SEQUENCES.map((seq) => (
              <li key={seq.id} className="flex flex-col rounded-lg border border-line bg-surface p-4 shadow-card">
                <p className="font-medium">{seq.name}</p>
                <p className="mt-0.5 text-sm text-ink-2">{seq.description}</p>
                <ol className="mt-3 grid gap-1 text-sm text-ink-2">
                  {seq.emails.map((e, i) => (
                    <li key={e.templateId} className="flex items-baseline gap-2">
                      <span className="w-20 shrink-0 text-xs text-ink-3">{i === 0 ? 'Day 1' : `+${e.waitDays} days`}</span>
                      <span>{STARTER_TEMPLATES.find((t) => t.id === e.templateId)?.name}</span>
                    </li>
                  ))}
                </ol>
                {canWrite && <div className="mt-3"><Button size="sm" disabled={busy} onClick={() => startFromSequence(seq)}>Use in a new campaign</Button></div>}
              </li>
            ))}
          </ul>
        </>
      )}

      {editor && (
        <TemplateDialog open onClose={() => setEditor(null)} id={editor.id} initial={editor.draft} path={path}
          onSaved={(t) => { setEditor(null); setNotice({ tone: 'ok', text: `Saved "${t.name}".` }); reload(); setTab('mine'); }} />
      )}

      <Dialog open={preview !== null} onClose={() => setPreview(null)} title={preview?.name ?? 'Preview'} description={`How it reads for a sample lead: ${SAMPLE_LEAD.firstName} ${SAMPLE_LEAD.lastName} at ${SAMPLE_LEAD.company}.`}>
        {preview && (
          <div className="grid gap-4">
            <div className="rounded-lg border border-line bg-canvas p-4">
              <p className="text-xs text-ink-3">Subject</p>
              <p className="font-medium">{renderTemplate(preview.subject, SAMPLE_LEAD).text}</p>
              <p className="mt-3 text-xs text-ink-3">Body</p>
              <pre className="whitespace-pre-wrap font-sans text-sm">{renderTemplate(preview.body, SAMPLE_LEAD).text}</pre>
            </div>
            {templateNotes(preview.subject, preview.body).map((n) => <p key={n} className="text-sm text-warn">{n}</p>)}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={() => setPreview(null)}>Close</Button>
              {canWrite && <Button variant="secondary" disabled={busy} onClick={() => startFromTemplate(preview)}>Use in a new campaign</Button>}
              {canWrite && preview.id && <Button variant="secondary" onClick={() => { const t = templates?.find((x) => x.id === preview.id); setPreview(null); if (t) setEditor({ id: t.id, draft: { name: t.name, category: t.category, subject: t.subject, body: t.body } }); }}>Edit</Button>}
              {canWrite && preview.starterId && !taken.has(preview.name.toLowerCase()) && <Button disabled={busy} onClick={() => void addStarters([preview.starterId!], 'one')}>Add to my templates</Button>}
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}

