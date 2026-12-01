'use client';

import type { WhatsAppTemplateDto } from '@niansmail/shared';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label, Select, Textarea } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/cn';
import { whatsappMode, type Step } from './model';

export interface WhatsAppApi {
  /** Where the workspace's WhatsApp connection stands. */
  state: 'loading' | 'none' | 'attention' | 'ready';
  /** Only admins and owners may send a test: it costs a message and reaches a phone. */
  canTest: boolean;
  /** The approved templates on the connected account, once they have been fetched. */
  templates: WhatsAppTemplateDto[] | undefined;
  templatesError: string | null;
  busy: string | null;
  results: Record<string, { ok: boolean; text: string }>;
  send: (step: Step, to: { countryCode: string; number: string }) => void;
}

/** Why a test cannot be sent right now, or an empty string when it can. */
export function whatsappTestBlock(wa: WhatsAppApi | undefined, ready: boolean): string {
  if (!wa || wa.state === 'loading') return 'Checking the WhatsApp connection…';
  if (wa.state === 'none') return 'Connect WhatsApp under Channels to send a test.';
  if (wa.state === 'attention') return 'The WhatsApp connection needs attention. Open Channels, then WhatsApp.';
  if (!wa.canTest) return 'Only admins and owners can send WhatsApp tests.';
  if (!ready) return 'Fill in the step first.';
  return '';
}

/** The fields of a WhatsApp step: an approved template with its variables, or plain text, and a test to one number. */
export function WhatsAppStepFields({ step, patch, wa }: { step: Step; patch: (p: Record<string, string>) => void; wa?: WhatsAppApi }) {
  const c = step.config;
  const mode = whatsappMode(c);
  const fid = (k: string) => `${step.id}-wa-${k}`;
  const [countryCode, setCountryCode] = useState('91');
  const [number, setNumber] = useState('');
  const [agreed, setAgreed] = useState(false);
  const template = wa?.templates?.find((t) => t.name === c.templateName);
  const filled = mode === 'template' ? Boolean(c.templateName?.trim()) : Boolean(c.message?.trim());
  const blocked = whatsappTestBlock(wa, filled);
  const result = wa?.results[step.id];
  const sending = wa?.busy === step.id;

  return (
    <div className="grid gap-4">
      <div className="max-w-sm">
        <Label htmlFor={fid('mode')}>What to send</Label>
        <Select id={fid('mode')} value={mode} onChange={(e) => patch({ mode: e.target.value })}>
          <option value="template">An approved template (recommended)</option>
          <option value="text">Plain text (only after they wrote to you)</option>
        </Select>
      </div>

      {mode === 'template' ? (
        <>
          {wa?.templates && wa.templates.length > 0 ? (
            <div className="max-w-sm">
              <Label htmlFor={fid('tpl')}>Template</Label>
              <Select id={fid('tpl')} value={c.templateName ?? ''} onChange={(e) => { const t = wa.templates!.find((x) => x.name === e.target.value); patch({ templateName: e.target.value, ...(t ? { templateLanguage: t.language } : {}) }); }}>
                <option value="">Choose a template…</option>
                {c.templateName && !template && <option value={c.templateName}>{c.templateName} (not in your approved list)</option>}
                {wa.templates.map((t) => <option key={t.name} value={t.name}>{t.name}{t.category ? ` (${t.category})` : ''}</option>)}
              </Select>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
              <div><Label htmlFor={fid('tpl')}>Template name</Label><Input id={fid('tpl')} value={c.templateName ?? ''} onChange={(e) => patch({ templateName: e.target.value })} placeholder="start_chat" autoCapitalize="none" spellCheck={false} /></div>
              <div><Label htmlFor={fid('lang')}>Language</Label><Input id={fid('lang')} value={c.templateLanguage ?? 'en'} onChange={(e) => patch({ templateLanguage: e.target.value })} placeholder="en" autoCapitalize="none" spellCheck={false} /></div>
            </div>
          )}
          {wa?.templatesError && <p role="alert" className="text-sm text-danger">{wa.templatesError}</p>}
          {template?.bodyText && <p className="rounded-lg bg-canvas p-3 text-sm text-ink-2"><span className="block text-xs font-medium text-ink-3">The template says</span>{template.bodyText}</p>}
          <div>
            <Label htmlFor={fid('vars')}>Template variables (optional)</Label>
            <Textarea id={fid('vars')} value={c.variables ?? ''} onChange={(e) => patch({ variables: e.target.value })} placeholder={'customer_name: {{first_name|there}}'} className="min-h-20 font-mono text-sm" spellCheck={false} />
            <p className="mt-1.5 text-xs text-ink-3">One per line, as name: value, using the names in your template. Values can use {'{{first_name|there}}'}, filled in for each lead.</p>
          </div>
        </>
      ) : (
        <div>
          <Label htmlFor={fid('msg')}>Message</Label>
          <Textarea id={fid('msg')} value={c.message ?? ''} onChange={(e) => patch({ message: e.target.value })} placeholder={'Hi {{first_name|there}}, …'} className="min-h-28" />
          <p className="mt-1.5 text-xs text-ink-3">WhatsApp accepts plain text only within 24 hours after the person last wrote to your WhatsApp number. To message anyone else, use an approved template.</p>
        </div>
      )}

      <div className="grid gap-3 rounded-lg bg-canvas p-3">
        <p className="text-sm font-medium">Send a test</p>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-20"><Label htmlFor={fid('cc')}>Country code</Label><Input id={fid('cc')} inputMode="numeric" value={countryCode} onChange={(e) => setCountryCode(e.target.value.replace(/\D/g, '').slice(0, 3))} /></div>
          <div className="min-w-40 flex-1 sm:max-w-56"><Label htmlFor={fid('num')}>WhatsApp number</Label><Input id={fid('num')} inputMode="tel" value={number} onChange={(e) => setNumber(e.target.value)} placeholder="7011069829" autoComplete="off" /></div>
        </div>
        <label className="flex items-start gap-2 text-sm text-ink-2">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-brand-600)]" />
          <span>This number is mine, or the person agreed to get this test.</span>
        </label>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button type="button" size="sm" variant="secondary" disabled={blocked !== '' || !agreed || !countryCode || number.replace(/\D/g, '').length < 4 || wa?.busy != null} onClick={() => wa?.send(step, { countryCode, number })}>
            {sending ? 'Sending…' : 'Send test WhatsApp'}
          </Button>
          <span className="text-xs text-ink-3">
            {blocked ? (wa?.state === 'none' || wa?.state === 'attention' ? <>{blocked.replace(/ under Channels.*$| Open Channels.*$/, '')} <Link href="/channels/whatsapp" className="font-medium text-brand-700 hover:underline">Open Channels</Link></> : blocked) : 'Sends a real WhatsApp message and uses one of your MyOperator messages. Waits and conditions are skipped.'}
          </span>
          {result && <p role="status" className={cn('w-full text-sm', result.ok ? 'text-ok' : 'text-danger')}>{result.text}</p>}
        </div>
      </div>
    </div>
  );
}
