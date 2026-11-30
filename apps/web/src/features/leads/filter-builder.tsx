'use client';

import { FILTER_FIELDS, LEAD_STATUSES, OPERATORS_BY_KIND, OPERATOR_LABELS, STATUS_LABELS, VALUELESS_OPERATORS, type Operator } from '@niansmail/shared';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/field';
import { cn } from '@/lib/cn';
import { emptyGroup, fieldKind, MAX_UI_DEPTH, newRule, type CustomFieldDef, type UiGroup, type UiNode, type UiRule } from './filter-model';
import type { Meta } from './hooks';

interface Ctx { custom: CustomFieldDef[]; meta: Meta; rootLabel: string }

function ChipPicker({ options, value, onChange, label }: { options: { value: string; label: string }[]; value: string[]; onChange: (v: string[]) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.length === 0 && <span className="text-sm text-ink-3">Nothing to choose from yet.</span>}
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button key={o.value} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
            className={cn('h-8 rounded-full border px-3 text-sm transition-colors', on ? 'border-brand-500 bg-brand-50 font-medium text-brand-700' : 'border-line-strong text-ink-2 hover:bg-sunken')}>{o.label}</button>
        );
      })}
    </div>
  );
}

function ValueEditor({ rule, kind, ctx, onChange }: { rule: UiRule; kind: string; ctx: Ctx; onChange: (v: unknown) => void }) {
  const multi = rule.operator === 'in' || rule.operator === 'not_in';
  const arr = Array.isArray(rule.value) ? (rule.value as string[]) : [];
  const text = typeof rule.value === 'string' || typeof rule.value === 'number' ? String(rule.value) : '';
  const label = `Value for ${rule.field}`;
  if (VALUELESS_OPERATORS.includes(rule.operator)) return <span className="text-sm text-ink-3">No value needed</span>;
  if (kind === 'enum') {
    const opts = LEAD_STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] }));
    return multi ? <ChipPicker label={label} options={opts} value={arr} onChange={onChange} />
      : <Select aria-label={label} value={text} onChange={(e) => onChange(e.target.value)}><option value="">Choose…</option>{opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select>;
  }
  if (kind === 'owner') return <Select aria-label={label} value={text} onChange={(e) => onChange(e.target.value)}><option value="">Choose…</option>{ctx.meta.members.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}</Select>;
  if (kind === 'lists') {
    const opts = ctx.meta.lists.map((l) => ({ value: l.id, label: l.name }));
    return multi ? <ChipPicker label={label} options={opts} value={arr} onChange={onChange} />
      : <Select aria-label={label} value={text} onChange={(e) => onChange(e.target.value)}><option value="">Choose…</option>{opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select>;
  }
  if (kind === 'tags') {
    const opts = ctx.meta.tags.map((t) => ({ value: t.name, label: t.name }));
    return multi ? <ChipPicker label={label} options={opts} value={arr} onChange={onChange} />
      : <Select aria-label={label} value={text} onChange={(e) => onChange(e.target.value)}><option value="">Choose…</option>{opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select>;
  }
  if (kind === 'date' || kind === 'custom_date') return <Input type="date" aria-label={label} value={text.slice(0, 10)} onChange={(e) => onChange(e.target.value)} />;
  if (kind === 'custom_boolean') return <Select aria-label={label} value={text} onChange={(e) => onChange(e.target.value)}><option value="">Choose…</option><option value="true">Yes</option><option value="false">No</option></Select>;
  if (multi) return <Input aria-label={label} placeholder="Separate values with commas" value={arr.join(', ')} onChange={(e) => onChange(e.target.value.split(',').map((s) => s.trim()).filter(Boolean))} />;
  return <Input aria-label={label} type={kind === 'custom_number' ? 'number' : 'text'} placeholder={kind === 'custom_number' ? '0' : 'Type a value'} value={text} onChange={(e) => onChange(e.target.value)} />;
}

function RuleRow({ rule, ctx, onChange, onRemove }: { rule: UiRule; ctx: Ctx; onChange: (r: UiRule) => void; onRemove: () => void }) {
  const kind = fieldKind(rule.field, ctx.custom);
  const ops = OPERATORS_BY_KIND[kind];
  const changeField = (field: string) => {
    const k = fieldKind(field, ctx.custom);
    const first = OPERATORS_BY_KIND[k][0]!;
    onChange({ ...rule, field, operator: OPERATORS_BY_KIND[k].includes(rule.operator) ? rule.operator : first, value: '' });
  };
  const changeOp = (operator: Operator) => onChange({ ...rule, operator, value: operator === 'in' || operator === 'not_in' ? [] : Array.isArray(rule.value) ? '' : rule.value });
  return (
    <div className="grid items-start gap-2 sm:grid-cols-[170px_170px_1fr_auto]">
      <Select aria-label="Field" value={rule.field} onChange={(e) => changeField(e.target.value)}>
        <optgroup label="Lead">{FILTER_FIELDS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</optgroup>
        {ctx.custom.length > 0 && <optgroup label="Custom fields">{ctx.custom.map((c) => <option key={c.key} value={`custom.${c.key}`}>{c.label}</option>)}</optgroup>}
      </Select>
      <Select aria-label="Condition" value={rule.operator} onChange={(e) => changeOp(e.target.value as Operator)}>
        {ops.map((o) => <option key={o} value={o}>{OPERATOR_LABELS[o]}</option>)}
      </Select>
      <div className="min-w-0"><ValueEditor rule={rule} kind={kind} ctx={ctx} onChange={(v) => onChange({ ...rule, value: v })} /></div>
      <Button variant="ghost" size="sm" aria-label="Remove condition" onClick={onRemove}><Trash2 className="size-4" /></Button>
    </div>
  );
}

function GroupBox({ group, depth, ctx, onChange, onRemove }: { group: UiGroup; depth: number; ctx: Ctx; onChange: (g: UiGroup) => void; onRemove?: () => void }) {
  const setChild = (i: number, n: UiNode) => onChange({ ...group, children: group.children.map((c, j) => (j === i ? n : c)) });
  const removeChild = (i: number) => onChange({ ...group, children: group.children.filter((_, j) => j !== i) });
  return (
    <div className={cn('grid gap-3 rounded-lg border p-3', depth === 0 ? 'border-transparent p-0' : 'border-line bg-canvas')}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-ink-2">{depth === 0 ? ctx.rootLabel : 'Match'}</span>
        <Select aria-label="How conditions combine" className="h-8 w-auto py-0" value={group.mode} onChange={(e) => onChange({ ...group, mode: e.target.value as UiGroup['mode'] })}>
          <option value="all">all of these</option><option value="any">any of these</option><option value="none">none of these</option>
        </Select>
        {onRemove && <Button variant="ghost" size="sm" className="ml-auto" onClick={onRemove}>Remove group</Button>}
      </div>
      {group.children.map((c, i) => c.type === 'rule'
        ? <RuleRow key={c.id} rule={c} ctx={ctx} onChange={(r) => setChild(i, r)} onRemove={() => removeChild(i)} />
        : <GroupBox key={c.id} group={c} depth={depth + 1} ctx={ctx} onChange={(g) => setChild(i, g)} onRemove={() => removeChild(i)} />)}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={() => onChange({ ...group, children: [...group.children, newRule()] })}><Plus className="size-3.5" />Add condition</Button>
        {depth + 1 < MAX_UI_DEPTH && <Button variant="ghost" size="sm" onClick={() => onChange({ ...group, children: [...group.children, { ...emptyGroup(), children: [newRule()] }] })}>Add group</Button>}
      </div>
    </div>
  );
}

/** `rootLabel` words the top line for where the filter is used ("Show leads that match" on the Leads page). */
export function FilterBuilder({ value, onChange, meta, rootLabel = 'Show leads that match' }: { value: UiGroup; onChange: (g: UiGroup) => void; meta: Meta; rootLabel?: string }) {
  return <GroupBox group={value} depth={0} ctx={{ custom: meta.customFields, meta, rootLabel }} onChange={onChange} />;
}
