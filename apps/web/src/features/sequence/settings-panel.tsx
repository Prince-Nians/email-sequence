'use client';

import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { useId, useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label, Select } from '@/components/ui/field';
import { cn } from '@/lib/cn';
import { DAYS, scheduleSummary, validateSettings, type CampaignSettings, type Day } from './settings';

function Section({ title, subtitle, chips, children, defaultOpen = false }: { title: string; subtitle: string; chips?: string[]; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <Card>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="flex w-full items-start justify-between gap-4 px-5 py-4 text-left">
        <span>
          <span className="block font-semibold">{title}</span>
          <span className="block text-sm text-ink-2">{subtitle}</span>
          {!open && chips && <span className="mt-2 flex flex-wrap gap-1.5">{chips.map((c) => <Badge key={c}>{c}</Badge>)}</span>}
        </span>
        <ChevronDown className={cn('mt-1 size-4 shrink-0 text-ink-3 transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && <div id={id} className="border-t border-line px-5 py-5">{children}</div>}
    </Card>
  );
}

function Check({ id, label, hint, checked, disabled, onChange }: { id: string; label: string; hint?: string; checked: boolean; disabled?: boolean; onChange?: (v: boolean) => void }) {
  return (
    <div className="flex items-start gap-3">
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange?.(e.target.checked)} className="mt-1 size-4 accent-[var(--color-brand-600)]" />
      <label htmlFor={id}><span className="block font-medium">{label}</span>{hint && <span className="block text-sm text-ink-2">{hint}</span>}</label>
    </div>
  );
}

export function SettingsPanel({ value, onChange }: { value: CampaignSettings; onChange: (s: CampaignSettings) => void }) {
  const set = <K extends keyof CampaignSettings>(k: K, v: CampaignSettings[K]) => onChange({ ...value, [k]: v });
  const errors = validateSettings(value);
  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [value.timezone];
  const toggleDay = (d: Day) => set('days', value.days.includes(d) ? value.days.filter((x) => x !== d) : DAYS.filter((x) => x === d || value.days.includes(x)));

  return (
    <div className="mx-auto grid max-w-2xl gap-4">
      <Section title="Mailboxes to send from" subtitle="Emails rotate across the mailboxes you choose, within each one's daily limit." chips={['No mailboxes selected']} defaultOpen>
        <p className="text-sm text-ink-2">You have not connected a mailbox yet. <Link href="/mailboxes" className="font-medium text-brand-700 underline underline-offset-2">Go to Mailboxes</Link> to connect one, then come back to choose it here.</p>
      </Section>

      <Section title="Schedule and limits" subtitle="When emails can go out, and how many per day." chips={scheduleSummary(value)}>
        <div className="grid gap-5">
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">Sending days</legend>
            <div className="flex flex-wrap gap-1.5">
              {DAYS.map((d) => (
                <button key={d} type="button" aria-pressed={value.days.includes(d)} onClick={() => toggleDay(d)}
                  className={cn('h-8 min-w-12 rounded-md border px-3 text-sm font-medium transition-colors', value.days.includes(d) ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-line-strong text-ink-2 hover:bg-sunken')}>{d}</button>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-3">
            <div><Label htmlFor="start">From</Label><Input id="start" type="time" value={value.startTime} onChange={(e) => set('startTime', e.target.value)} /></div>
            <div><Label htmlFor="end">Until</Label><Input id="end" type="time" value={value.endTime} onChange={(e) => set('endTime', e.target.value)} /></div>
            <div><Label htmlFor="limit">Emails per day</Label><Input id="limit" type="number" min={1} value={value.dailyLimit} onChange={(e) => set('dailyLimit', Number(e.target.value))} /></div>
          </div>
          <div className="max-w-sm"><Label htmlFor="tz">Time zone</Label>
            <Select id="tz" value={value.timezone} onChange={(e) => set('timezone', e.target.value)}>
              {zones.map((z) => <option key={z} value={z}>{z}</option>)}
            </Select>
            <p className="mt-1.5 text-xs text-ink-3">Hours follow this time zone, including daylight saving changes.</p>
          </div>
          {errors.length > 0 && <ul role="alert" className="grid gap-1 text-sm text-danger">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        </div>
      </Section>

      <Section title="Stop rules and tracking" subtitle="When a lead leaves the sequence, and what you measure." chips={[value.stopOnReply ? 'Stops on reply' : 'Keeps going after replies', value.trackOpens ? 'Opens tracked' : 'Opens not tracked']}>
        <div className="grid gap-4">
          <Check id="stop-reply" label="Stop when a lead replies" hint="Recommended. Future steps for that lead are cancelled, even if already queued." checked={value.stopOnReply} onChange={(v) => set('stopOnReply', v)} />
          <Check id="stop-bounce" label="Stop when an email bounces" hint="Always on. Bounced addresses are never emailed again." checked disabled />
          <Check id="stop-unsub" label="Stop when a lead unsubscribes" hint="Always on. Required by law and enforced at send time." checked disabled />
          <hr className="border-line" />
          <Check id="track-opens" label="Track opens" hint="Open counts are estimates. Apple Mail Privacy Protection and image blocking make them unreliable." checked={value.trackOpens} onChange={(v) => set('trackOpens', v)} />
          <Check id="track-clicks" label="Track link clicks" hint="Rewrites links through a tracking domain, which can affect deliverability." checked={value.trackClicks} onChange={(v) => set('trackClicks', v)} />
        </div>
      </Section>
      <p className="text-center text-xs text-ink-3">These settings stay in this tab until campaigns can be saved (milestone M6).</p>
    </div>
  );
}
