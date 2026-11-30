'use client';

import {
  bracketPlaceholders, emailTemplateSchema, renderTemplate, SAMPLE_LEAD, TEMPLATE_CATEGORIES, templateProblems,
  type EmailTemplateDto, type TemplateCategory,
} from '@niansmail/shared';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label, Select, Textarea } from '@/components/ui/field';
import { FormField } from '@/components/ui/form-field';
import { api, ApiError } from '@/lib/api';
import { insertText, VARIABLE_CHIPS } from './insert';

export interface TemplateDraft { name: string; category: TemplateCategory; subject: string; body: string }

/** What is wrong or unfinished in a template, in plain words. Warnings do not stop it being saved. */
export function templateNotes(subject: string, body: string): string[] {
  const text = `${subject}\n${body}`;
  const p = templateProblems(text);
  const notes: string[] = [];
  if (p.unknown.length) notes.push(`${p.unknown.map((n) => `{{${n}}}`).join(', ')} ${p.unknown.length === 1 ? 'is not a variable' : 'are not variables'}.`);
  if (p.missingFallback.length) notes.push(`Add a fallback for ${p.missingFallback.join(', ')}, like {{${p.missingFallback[0]}|there}}, or an email to a lead without it will not send.`);
  const brackets = bracketPlaceholders(text);
  if (brackets.length) notes.push(`Replace ${brackets.join(', ')} with your own words before you use this.`);
  return notes;
}

function Form({ initial, id, path, onSaved, onClose }: { initial: TemplateDraft; id: string | null; path: (p?: string) => string; onSaved: (t: EmailTemplateDto) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<TemplateDraft>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [focused, setFocused] = useState<'subject' | 'body'>('body');

  const insert = (text: string) => {
    const el = focused === 'subject' ? subjectRef.current : bodyRef.current;
    if (!el) return;
    const r = insertText(el.value, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length, text);
    setDraft((d) => ({ ...d, [focused]: r.value }));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(r.cursor, r.cursor); });
  };

  const submit = async () => {
    setFormError(null);
    const parsed = emailTemplateSchema.safeParse(draft);
    if (!parsed.success) { setErrors(Object.fromEntries(parsed.error.issues.map((i) => [i.path.join('.'), i.message]))); return; }
    setErrors({}); setBusy(true);
    try {
      const saved = id ? await api<EmailTemplateDto>(path(`/${id}`), { method: 'PUT', body: parsed.data }) : await api<EmailTemplateDto>(path(), { body: parsed.data });
      onSaved(saved);
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setErrors(e.fields);
      setFormError(e instanceof ApiError ? (Object.values(e.fields)[0] ?? e.message) : 'Something went wrong. Try again.');
    } finally { setBusy(false); }
  };

  const notes = templateNotes(draft.subject, draft.body);
  const subject = renderTemplate(draft.subject, SAMPLE_LEAD).text;
  const body = renderTemplate(draft.body, SAMPLE_LEAD).text;

  return (
    <form noValidate className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
        <FormField label="Template name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} error={errors.name} placeholder="e.g. Short intro" autoFocus />
        <div>
          <Label htmlFor="template-category">Category</Label>
          <Select id="template-category" className="h-10" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value as TemplateCategory })}>
            {TEMPLATE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </div>
      </div>
      <div>
        <Label htmlFor="template-subject">Subject</Label>
        <input id="template-subject" ref={subjectRef} value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} onFocus={() => setFocused('subject')}
          aria-invalid={errors.subject ? true : undefined} placeholder="Quick question for {{first_name|you}}" className="h-10 w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-3 aria-[invalid=true]:border-danger" />
        {errors.subject && <p className="mt-1.5 text-sm text-danger">{errors.subject}</p>}
      </div>
      <div>
        <Label htmlFor="template-body">Body</Label>
        <Textarea id="template-body" ref={bodyRef} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} onFocus={() => setFocused('body')} className="min-h-48" placeholder={'Hi {{first_name|there}},\n\n…'} aria-invalid={errors.body ? true : undefined} />
        {errors.body && <p className="mt-1.5 text-sm text-danger">{errors.body}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label={`Insert a variable into the ${focused}`}>
          <span className="text-xs text-ink-3">Insert into the {focused}:</span>
          {VARIABLE_CHIPS.map((c) => (
            <button key={c.label} type="button" onClick={() => insert(c.text)} className="h-7 rounded-full border border-line-strong px-2.5 text-xs font-medium text-ink-2 transition-colors hover:border-brand-500 hover:bg-brand-50 hover:text-brand-700">{c.label}</button>
          ))}
        </div>
      </div>

      <div className="rounded-lg bg-canvas p-3">
        <p className="text-xs font-medium text-ink-3">Preview for a sample lead ({SAMPLE_LEAD.firstName} {SAMPLE_LEAD.lastName} at {SAMPLE_LEAD.company})</p>
        <p className="mt-2 text-sm font-medium">{subject || <span className="text-ink-3">No subject yet</span>}</p>
        <pre className="mt-1 whitespace-pre-wrap font-sans text-sm text-ink-2">{body || 'No body yet'}</pre>
      </div>
      {notes.length > 0 && <ul className="grid gap-1 text-sm text-warn" aria-live="polite">{notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      {formError && <p role="alert" className="text-sm text-danger">{formError}</p>}
      <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving…' : id ? 'Save changes' : 'Save template'}</Button></div>
    </form>
  );
}

/** Create a template, or edit one when `id` is given. Mounted only while open, so it always starts from the draft it is given. */
export function TemplateDialog({ open, onClose, id, initial, path, onSaved, title }: {
  open: boolean; onClose: () => void; id: string | null; initial: TemplateDraft; path: (p?: string) => string; onSaved: (t: EmailTemplateDto) => void; title?: string;
}) {
  return (
    <Dialog open={open} onClose={onClose} title={title ?? (id ? 'Edit template' : 'New template')} description="A subject and body you can reuse in any campaign. Variables like {{first_name|there}} are filled in for each lead.">
      {open && <Form initial={initial} id={id} path={path} onSaved={onSaved} onClose={onClose} />}
    </Dialog>
  );
}
