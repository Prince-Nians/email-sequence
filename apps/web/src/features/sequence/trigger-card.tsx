'use client';

import { LEAD_STATUSES, STATUS_LABELS } from '@niansmail/shared';
import { AlertCircle, ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label, Select } from '@/components/ui/field';
import { cn } from '@/lib/cn';
import { FilterBuilder } from '@/features/leads/filter-builder';
import type { Meta } from '@/features/leads/hooks';
import { TONE_CLASS } from './step-meta';
import {
  describeEntryFilter, describeTrigger, setTriggerType, TRIGGER_ORDER, TRIGGERS, UNAVAILABLE_TRIGGERS, type Trigger, type TriggerType,
} from './trigger';

const GROUPS = ['Start by hand', 'When a lead changes', 'On a schedule'];

function Config({ trigger, onChange, meta, timezone, id }: { trigger: Trigger; onChange: (t: Trigger) => void; meta: Meta; timezone: string; id: string }) {
  const c = trigger.config;
  const set = (patch: Record<string, string>) => onChange({ ...trigger, config: { ...c, ...patch } });
  switch (trigger.type) {
    case 'manual': return null;
    case 'list_added':
      return (
        <div className="max-w-sm"><Label htmlFor={`${id}-list`}>List</Label>
          <Select id={`${id}-list`} value={c.listId ?? ''} onChange={(e) => set({ listId: e.target.value })}>
            <option value="">Choose a list…</option>{meta.lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </Select>
          {meta.lists.length === 0 && <p className="mt-1.5 text-xs text-ink-3">You have no lists yet. Create one on the Leads page.</p>}
        </div>
      );
    case 'tag_added':
      return (
        <div className="max-w-sm"><Label htmlFor={`${id}-tag`}>Tag</Label>
          <Select id={`${id}-tag`} value={c.tag ?? ''} onChange={(e) => set({ tag: e.target.value })}>
            <option value="">Choose a tag…</option>{meta.tags.map((t) => <option key={t.id} value={t.name}>{t.name}</option>)}
          </Select>
          {meta.tags.length === 0 && <p className="mt-1.5 text-xs text-ink-3">You have no tags yet. Add one to a lead first.</p>}
        </div>
      );
    case 'status_changed':
      return (
        <div className="max-w-sm"><Label htmlFor={`${id}-status`}>Status becomes</Label>
          <Select id={`${id}-status`} value={c.status ?? ''} onChange={(e) => set({ status: e.target.value })}>
            <option value="">Choose a status…</option>{LEAD_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
          </Select>
        </div>
      );
    case 'field_updated':
      return (
        <div className="grid max-w-xl gap-3 sm:grid-cols-2">
          <div><Label htmlFor={`${id}-field`}>Custom field</Label>
            <Select id={`${id}-field`} value={c.field ?? ''} onChange={(e) => set({ field: e.target.value })}>
              <option value="">Choose a field…</option>{meta.customFields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
            </Select>
            {meta.customFields.length === 0 && <p className="mt-1.5 text-xs text-ink-3">You have no custom fields yet. Add one in Settings.</p>}
          </div>
          <div><Label htmlFor={`${id}-value`}>Becomes (optional)</Label><Input id={`${id}-value`} value={c.value ?? ''} onChange={(e) => set({ value: e.target.value })} placeholder="Any new value" /></div>
        </div>
      );
    case 'scheduled':
      return (
        <div>
          <div className="flex flex-wrap items-end gap-3">
            <div><Label htmlFor={`${id}-date`}>Date</Label><Input id={`${id}-date`} type="date" value={c.date ?? ''} onChange={(e) => set({ date: e.target.value })} className="w-44" /></div>
            <div><Label htmlFor={`${id}-time`}>Time</Label><Input id={`${id}-time`} type="time" value={c.time ?? ''} onChange={(e) => set({ time: e.target.value })} className="w-32" /></div>
          </div>
          <p className="mt-1.5 text-xs text-ink-3">In the campaign time zone, {timezone}. Messages still wait for your sending days and hours.</p>
        </div>
      );
  }
}

/**
 * The start of the sequence: what triggers it for a lead, and which leads are allowed to start. Collapsed it shows both in
 * one line each; open it edits them. Lists, tags, fields and statuses are the workspace's real ones.
 */
export function TriggerCard({ trigger, onChange, issues, meta, timezone }: { trigger: Trigger; onChange: (t: Trigger) => void; issues: string[]; meta: Meta; timezone: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const Icon = TRIGGERS[trigger.type].icon;
  const lookups = { lists: meta.lists, customFields: meta.customFields, timezone };
  const filterText = describeEntryFilter(trigger, meta.customFields);

  return (
    <section aria-label="Trigger and entry filter" className={cn('rounded-lg border bg-surface shadow-card transition-[border-color,box-shadow] duration-200', open ? 'border-brand-500 shadow-lift' : 'border-line hover:border-line-strong')}>
      <button type="button" aria-expanded={open} aria-controls={`${id}-panel`} onClick={() => setOpen(!open)} className="flex w-full items-start gap-3 px-4 py-3 text-left">
        <span className={cn('mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg', TONE_CLASS.brand)}><Icon className="size-4" aria-hidden /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-ink-3">Starts when</span>
          <span className="block font-medium">{describeTrigger(trigger, lookups)}</span>
          <span className="mt-0.5 block truncate text-sm text-ink-2"><span className="text-ink-3">Who: </span>{filterText}</span>
        </span>
        {issues.length > 0 && (
          <Badge tone="warn" className="shrink-0 whitespace-nowrap"><AlertCircle className="size-3" aria-hidden /><span className="sr-only sm:not-sr-only">{issues.length === 1 ? '1 issue' : `${issues.length} issues`}</span><span className="sm:hidden" aria-hidden>{issues.length}</span></Badge>
        )}
        <span className="mt-1 flex shrink-0 items-center gap-1 text-sm text-ink-2"><span className="hidden sm:inline">{open ? 'Done' : 'Edit'}</span><ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} aria-hidden /></span>
      </button>
      <div className="collapsible" data-open={open} inert={!open}>
        <div id={`${id}-panel`}>
          <div className="grid gap-6 border-t border-line px-4 py-5">
            <div className="grid gap-3">
              <div className="max-w-sm"><Label htmlFor={`${id}-type`}>Start when</Label>
                <Select id={`${id}-type`} value={trigger.type} onChange={(e) => onChange(setTriggerType(trigger, e.target.value as TriggerType))}>
                  {GROUPS.map((g) => (
                    <optgroup key={g} label={g}>
                      {TRIGGER_ORDER.filter((t) => TRIGGERS[t].group === g).map((t) => <option key={t} value={t}>{TRIGGERS[t].label}</option>)}
                    </optgroup>
                  ))}
                  <optgroup label="Not available yet">
                    {UNAVAILABLE_TRIGGERS.map((t) => <option key={t.label} disabled>{t.label}: {t.why}</option>)}
                  </optgroup>
                </Select>
              </div>
              <Config trigger={trigger} onChange={onChange} meta={meta} timezone={timezone} id={id} />
              <p className="max-w-xl text-sm text-ink-2">{TRIGGERS[trigger.type].help}</p>
            </div>
            <div className="grid gap-2">
              <p className="text-sm font-medium">Who can start <span className="font-normal text-ink-3">(optional)</span></p>
              <FilterBuilder value={trigger.filter} onChange={(filter) => onChange({ ...trigger, filter })} meta={meta} rootLabel="Only start leads that match" />
              <p className="text-xs text-ink-3">Leads who do not match are not started. With no conditions, every lead can start.</p>
            </div>
            {issues.length > 0 && <ul role="alert" className="grid gap-1 text-sm text-warn">{issues.map((m) => <li key={m}>{m}</li>)}</ul>}
          </div>
        </div>
      </div>
    </section>
  );
}
