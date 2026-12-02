'use client';

import {
  closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors,
  type Announcements, type DragEndEvent, type Modifier,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { AlertCircle, ArrowDown, ArrowUp, ChevronDown, Clock, GripVertical, Plus, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label, Select, Textarea } from '@/components/ui/field';
import { cn } from '@/lib/cn';
import { FilterBuilder } from '@/features/leads/filter-builder';
import { fromCondition, type UiGroup } from '@/features/leads/filter-model';
import type { Meta } from '@/features/leads/hooks';
import { UNCONNECTED } from './channels';
import {
  addStep, CONDITION_OPTIONS, moveStep, newStep, removeStep, reorderStep, sendsRightAfter, uid, updateConfig, updateFilter,
  type Issue, type Lane, type Step, type StepType, type Target,
} from './model';
import { STEP_GROUPS, STEP_META, summarize, TONE_CLASS } from './step-meta';
import { TriggerCard } from './trigger-card';
import type { Trigger } from './trigger';
import { WhatsAppStepFields, type WhatsAppApi } from './whatsapp-fields';

interface Ctx {
  issues: Issue[];
  openId: string | null;
  setOpenId: (id: string | null) => void;
  add: (t: Target, index: number, type: StepType) => void;
  remove: (id: string) => void;
  move: (id: string, dir: -1 | 1) => void;
  patch: (id: string, p: Record<string, string>) => void;
  setFilter: (id: string, g: UiGroup) => void;
  reorder: (t: Target, from: number, to: number) => void;
  meta: Meta;
  /** Sending a real test email of one step through the campaign's mailbox. Absent where that is not possible. */
  test?: TestApi;
  /** Saved and starter templates to start an email from, and a way to save a step's email as a template. */
  templates?: TemplatesApi;
  /** The workspace's WhatsApp connection, its approved templates, and sending a real test message. */
  whatsapp?: WhatsAppApi;
}

export interface TemplateOption { id: string; group: string; label: string; subject: string; body: string }
export interface TemplatesApi { options: TemplateOption[]; saveAs: (step: Step) => void; canSave: boolean }

export interface TestResult { ok: boolean; text: string }
export interface TestApi {
  /** False when the test cannot be sent yet, with `reason` saying why. */
  enabled: boolean;
  reason: string;
  to: string;
  setTo: (v: string) => void;
  /** The address is not the person's own, the mailbox's or a teammate's, so they must confirm it is theirs or that its owner agreed. */
  needsConfirm: boolean;
  confirmed: boolean;
  setConfirmed: (v: boolean) => void;
  from: string;
  busy: string | null;
  results: Record<string, TestResult>;
  send: (step: Step) => void;
}

/** Wraps one step so it can be dragged by its grip (mouse, trackpad, touch or keyboard) within its lane. `grip` is null when there is nothing to reorder. */
function SortableRow({ id, label, enabled, children }: { id: string; label: string; enabled: boolean; children: (grip: React.ReactNode) => React.ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled: !enabled });
  const style: React.CSSProperties = { transform: CSS.Translate.toString(transform), transition, position: 'relative', zIndex: isDragging ? 30 : undefined };
  const grip = enabled ? (
    <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`Drag to reorder ${label}`} title="Drag to reorder, or focus and press space"
      className="-ml-1 grid size-7 shrink-0 cursor-grab touch-none place-items-center rounded-md text-ink-3 hover:bg-sunken hover:text-ink active:cursor-grabbing">
      <GripVertical className="size-4" aria-hidden />
    </button>
  ) : null;
  return <div ref={setNodeRef} style={style} className={cn(isDragging && 'drop-shadow-xl')}>{children(grip)}</div>;
}

const verticalOnly: Modifier = ({ transform }) => ({ ...transform, x: 0 });

function AddMenu({ onPick, label = 'Add a step', compact }: { onPick: (t: StepType) => void; label?: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  return (
    <div ref={ref} className="relative flex justify-center">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        aria-label={compact ? label : undefined}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-surface text-sm font-medium text-ink-2 shadow-card transition-all duration-150 hover:scale-105 hover:border-brand-500 hover:text-brand-700 active:scale-95',
          compact ? 'size-6 justify-center' : 'h-8 px-3',
        )}
      >
        <Plus className="size-3.5" aria-hidden />
        {!compact && label}
      </button>
      {open && (
        <div id={id} role="menu" className="pop-in absolute top-full z-20 mt-2 max-h-96 w-80 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border border-line bg-surface p-1.5 shadow-pop">
          {STEP_GROUPS.map((g) => (
            <div key={g} className="py-1">
              <p className="px-2 pb-1 text-xs font-medium text-ink-3">{g}</p>
              {(Object.keys(STEP_META) as StepType[]).filter((t) => STEP_META[t].group === g).map((t) => {
                const { label: l, icon: Icon, hint, tone } = STEP_META[t];
                return (
                  <button key={t} type="button" role="menuitem" onClick={() => { onPick(t); setOpen(false); }}
                    className="flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-sunken">
                    <span className={cn('mt-0.5 grid size-6 shrink-0 place-items-center rounded-md', TONE_CLASS[tone])}><Icon className="size-3.5" aria-hidden /></span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-medium">{l}{UNCONNECTED[t] && <Badge className="whitespace-nowrap font-normal">Not connected</Badge>}</span>
                      <span className="block text-xs text-ink-3">{hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Connector({ children }: { children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center">
      <span className="flow-line block h-5" aria-hidden />
      {children}
      <span className="flow-line block h-5" aria-hidden />
    </div>
  );
}

function StepFields({ step, ctx }: { step: Step; ctx: Ctx }) {
  const c = step.config;
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => ctx.patch(step.id, { [k]: e.target.value });
  const fid = (k: string) => `${step.id}-${k}`;
  switch (step.type) {
    case 'email':
      return (
        <div className="grid gap-4">
          {ctx.templates && ctx.templates.options.length > 0 && (
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-0 flex-1 sm:max-w-sm">
                <Label htmlFor={fid('t')}>Start from a template</Label>
                <Select id={fid('t')} value="" onChange={(e) => {
                  const o = ctx.templates!.options.find((x) => x.id === e.target.value);
                  if (!o) return;
                  if ((c.subject?.trim() || c.body?.trim()) && !window.confirm('Replace this email\'s subject and body with the template?')) return;
                  ctx.patch(step.id, { subject: o.subject, body: o.body });
                }}>
                  <option value="">Choose a template…</option>
                  {[...new Set(ctx.templates.options.map((o) => o.group))].map((g) => (
                    <optgroup key={g} label={g}>{ctx.templates!.options.filter((o) => o.group === g).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</optgroup>
                  ))}
                </Select>
              </div>
              {ctx.templates.canSave && <Button type="button" size="sm" variant="ghost" onClick={() => ctx.templates!.saveAs(step)}>Save as template</Button>}
            </div>
          )}
          <div><Label htmlFor={fid('s')}>Subject</Label><Input id={fid('s')} value={c.subject} onChange={set('subject')} placeholder="Quick question, {{first_name|there}}" /></div>
          <div>
            <Label htmlFor={fid('b')}>Body</Label>
            <Textarea id={fid('b')} value={c.body} onChange={set('body')} placeholder={'Hi {{first_name|there}},\n\n…'} className="min-h-40" />
            <p className="mt-1.5 text-xs text-ink-3">Variables like {'{{first_name|there}}'} need a fallback after the bar, or the email will not send.</p>
          </div>
          {ctx.test && (
            <div className="grid gap-3 rounded-lg bg-canvas p-3">
              <p className="text-sm font-medium">Send a test email</p>
              <div className="max-w-sm">
                <Label htmlFor={fid('to')}>Send to</Label>
                <Input id={fid('to')} type="email" value={ctx.test.to} onChange={(e) => ctx.test!.setTo(e.target.value)} placeholder="name@example.com" autoComplete="off" autoCapitalize="none" spellCheck={false} />
              </div>
              {ctx.test.needsConfirm && (
                <label className="flex items-start gap-2 text-sm text-ink-2">
                  <input type="checkbox" checked={ctx.test.confirmed} onChange={(e) => ctx.test!.setConfirmed(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-brand-600)]" />
                  <span>This address is mine, or the person agreed to get this test.</span>
                </label>
              )}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <Button type="button" size="sm" variant="secondary" disabled={!ctx.test.enabled || ctx.test.busy !== null} onClick={() => ctx.test!.send(step)}>
                  {ctx.test.busy === step.id ? 'Sending…' : 'Send test email'}
                </Button>
                <span className="text-xs text-ink-3">{ctx.test.enabled ? `Goes from ${ctx.test.from}. Waits and conditions are skipped, and the email is marked as a test.` : ctx.test.reason}</span>
                {ctx.test.results[step.id] && (
                  <p role="status" className={cn('w-full text-sm', ctx.test.results[step.id]!.ok ? 'text-ok' : 'text-danger')}>{ctx.test.results[step.id]!.text}</p>
                )}
              </div>
            </div>
          )}
        </div>
      );
    case 'wait':
      return (
        <div className="flex items-end gap-3">
          <div className="w-24"><Label htmlFor={fid('a')}>Wait for</Label><Input id={fid('a')} type="number" min={1} value={c.amount} onChange={set('amount')} /></div>
          <div className="w-40"><Label htmlFor={fid('u')} className="sr-only">Unit</Label>
            <Select id={fid('u')} value={c.unit} onChange={set('unit')}>
              <option value="minutes">minutes</option><option value="hours">hours</option><option value="days">days</option><option value="business_days">business days</option>
            </Select></div>
        </div>
      );
    case 'condition':
      return (
        <div className="grid max-w-sm gap-3">
          <div><Label htmlFor={fid('c')}>If</Label>
            <Select id={fid('c')} value={c.check} onChange={set('check')}>
              {CONDITION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </Select></div>
          {(c.check === 'has_tag' || c.check === 'field') && (
            <div><Label htmlFor={fid('v')}>{c.check === 'has_tag' ? 'Tag' : 'Field and value'}</Label><Input id={fid('v')} value={c.value} onChange={set('value')} /></div>
          )}
        </div>
      );
    case 'filter':
      return (
        <div className="grid gap-3">
          <FilterBuilder value={step.filter ?? fromCondition(null)} onChange={(g) => ctx.setFilter(step.id, g)} meta={ctx.meta} rootLabel="Carry on only if the lead matches" />
          <p className="text-xs text-ink-3">Leads who do not match leave the sequence here and are not contacted again by this campaign.</p>
        </div>
      );
    case 'tag': return <div className="max-w-sm"><Label htmlFor={fid('t')}>Tag name</Label><Input id={fid('t')} value={c.tag} onChange={set('tag')} /></div>;
    case 'field':
      return <div className="grid max-w-md grid-cols-2 gap-3"><div><Label htmlFor={fid('f')}>Field</Label><Input id={fid('f')} value={c.field} onChange={set('field')} /></div><div><Label htmlFor={fid('v')}>Value</Label><Input id={fid('v')} value={c.value} onChange={set('value')} /></div></div>;
    case 'webhook': return <div><Label htmlFor={fid('u')}>Webhook URL</Label><Input id={fid('u')} value={c.url} onChange={set('url')} placeholder="https://" /></div>;
    case 'notify': return <div><Label htmlFor={fid('m')}>Message</Label><Input id={fid('m')} value={c.message} onChange={set('message')} /></div>;
    case 'linkedin_task':
      return (
        <div className="grid max-w-md gap-3">
          <div><Label htmlFor={fid('a')}>Task</Label>
            <Select id={fid('a')} value={c.action} onChange={set('action')}>
              <option value="view_profile">View profile</option><option value="connection_request">Send connection request</option><option value="send_message">Send message</option>
            </Select></div>
          <div><Label htmlFor={fid('n')}>Note for the person doing it</Label><Input id={fid('n')} value={c.note} onChange={set('note')} /></div>
          <p className="text-xs text-ink-3">This creates a task for a teammate. Nothing is sent to LinkedIn automatically.</p>
        </div>
      );
    case 'whatsapp': return <WhatsAppStepFields step={step} patch={(p) => ctx.patch(step.id, p)} wa={ctx.whatsapp} />;
    case 'sms':
      return (
        <div className="grid gap-3">
          <div><Label htmlFor={fid('m')}>Message</Label><Textarea id={fid('m')} value={c.message} onChange={set('message')} placeholder={'Hi {{first_name|there}}, …'} className="min-h-24" /></div>
          <p className="text-xs text-ink-3">{c.message?.length ?? 0} characters. Messages over 160 characters are sent as several parts and cost more. When SMS is connected, a lead who replies STOP will not be texted again.</p>
        </div>
      );
    case 'stop': return <p className="text-sm text-ink-2">Leads who reach this step leave the sequence and are not contacted again.</p>;
  }
}

function StepCard({ step, index, count, ctx, handle }: { step: Step; index: number; count: number; ctx: Ctx; handle: React.ReactNode }) {
  const meta = STEP_META[step.type];
  const open = ctx.openId === step.id;
  const stepIssues = ctx.issues.filter((i) => i.stepId === step.id);
  const Icon = meta.icon;
  return (
    <div className={cn('pop-in rounded-lg border bg-surface shadow-card transition-[border-color,box-shadow] duration-200', open ? 'border-brand-500 shadow-lift' : 'border-line hover:border-line-strong')}>
      <div className="flex items-center gap-3 px-4 py-3">
        {handle}
        <button type="button" aria-expanded={open} onClick={() => ctx.setOpenId(open ? null : step.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg', TONE_CLASS[meta.tone])}><Icon className="size-4" aria-hidden /></span>
          <span className="min-w-0">
            <span className="block truncate font-medium">{meta.label}</span>
            <span className="block truncate text-sm text-ink-2">{summarize(step, ctx.meta.customFields)}</span>
          </span>
        </button>
        {stepIssues.length > 0 && (
          <Badge tone="warn" className="shrink-0 whitespace-nowrap">
            <AlertCircle className="size-3" aria-hidden />
            <span className="sr-only sm:not-sr-only">{stepIssues.length === 1 ? '1 issue' : `${stepIssues.length} issues`}</span>
            <span className="sm:hidden" aria-hidden>{stepIssues.length}</span>
          </Badge>
        )}
        <div className="flex items-center">
          {count > 1 && <><button type="button" aria-label={`Move ${meta.label} up`} disabled={index === 0} onClick={() => ctx.move(step.id, -1)} className="grid size-7 place-items-center rounded-md text-ink-3 hover:bg-sunken hover:text-ink disabled:opacity-30"><ArrowUp className="size-3.5" /></button>
          <button type="button" aria-label={`Move ${meta.label} down`} disabled={index === count - 1} onClick={() => ctx.move(step.id, 1)} className="grid size-7 place-items-center rounded-md text-ink-3 hover:bg-sunken hover:text-ink disabled:opacity-30"><ArrowDown className="size-3.5" /></button></>}
          <button type="button" aria-label={`Delete ${meta.label}`} onClick={() => ctx.remove(step.id)} className="grid size-7 place-items-center rounded-md text-ink-3 hover:bg-danger-bg hover:text-danger"><Trash2 className="size-3.5" /></button>
          <button type="button" aria-label={open ? 'Collapse step' : 'Expand step'} onClick={() => ctx.setOpenId(open ? null : step.id)} className="grid size-7 place-items-center rounded-md text-ink-3 hover:bg-sunken"><ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} /></button>
        </div>
      </div>
      <div className="collapsible" data-open={open} inert={!open}>
        <div>
          <div className="border-t border-line px-4 py-4">
            <StepFields step={step} ctx={ctx} />
            {stepIssues.length > 0 && (
              <ul className="mt-4 grid gap-1 text-sm text-warn">{stepIssues.map((i, k) => <li key={k}>{i.message}</li>)}</ul>
            )}
          </div>
        </div>
      </div>
      {step.type === 'condition' && (
        <div className="grid gap-3 border-t border-line bg-canvas/60 p-3 md:grid-cols-2">
          {(['yes', 'no'] as const).map((lane) => (
            <div key={lane} className="rounded-md border border-line bg-surface p-3">
              <p className="mb-1 flex items-center gap-2 text-sm font-medium">
                <Badge tone={lane === 'yes' ? 'ok' : 'neutral'}>{lane === 'yes' ? 'Yes' : 'No'}</Badge>
                <span className="text-ink-3 font-normal">{lane === 'yes' ? 'Condition is true' : 'Condition is false'}</span>
              </p>
              <StepList steps={(lane === 'yes' ? step.yes : step.no) ?? []} target={{ parentId: step.id, lane }} ctx={ctx} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * A pause between two steps, edited in place (no need to open it): "Wait [2] [days] before the next step".
 * It is still an ordinary Wait step in the sequence, so it can be moved or deleted like any other.
 */
function WaitRow({ step, index, count, ctx, handle }: { step: Step; index: number; count: number; ctx: Ctx; handle: React.ReactNode }) {
  const c = step.config;
  const issues = ctx.issues.filter((i) => i.stepId === step.id);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => ctx.patch(step.id, { [k]: e.target.value });
  const amountId = `${step.id}-a`;
  return (
    <div className="pop-in rounded-lg border border-line bg-surface shadow-card">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:flex-nowrap">
        {handle}
        <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg', TONE_CLASS.warn)}><Clock className="size-4" aria-hidden /></span>
        <label htmlFor={amountId} className="font-medium">Wait</label>
        <Input id={amountId} type="number" min={1} value={c.amount} onChange={set('amount')} aria-invalid={issues.length > 0} className="w-20 shrink-0" />
        <Select aria-label="Time unit" value={c.unit} onChange={set('unit')} className="w-40 shrink-0">
          <option value="minutes">minutes</option><option value="hours">hours</option><option value="days">days</option><option value="business_days">business days</option>
        </Select>
        <span className="order-last basis-full text-sm text-ink-2 sm:order-none sm:min-w-0 sm:flex-1 sm:basis-auto sm:truncate">before the next step</span>
        <div className="ml-auto flex shrink-0 items-center">
          {count > 1 && <><button type="button" aria-label="Move Wait up" disabled={index === 0} onClick={() => ctx.move(step.id, -1)} className="grid size-7 place-items-center rounded-md text-ink-3 hover:bg-sunken hover:text-ink disabled:opacity-30"><ArrowUp className="size-3.5" /></button>
          <button type="button" aria-label="Move Wait down" disabled={index === count - 1} onClick={() => ctx.move(step.id, 1)} className="grid size-7 place-items-center rounded-md text-ink-3 hover:bg-sunken hover:text-ink disabled:opacity-30"><ArrowDown className="size-3.5" /></button></>}
          <button type="button" aria-label="Delete Wait" onClick={() => ctx.remove(step.id)} className="grid size-7 place-items-center rounded-md text-ink-3 hover:bg-danger-bg hover:text-danger"><Trash2 className="size-3.5" /></button>
        </div>
      </div>
      {issues.length > 0 && <p className="px-4 pb-2.5 text-sm text-warn">{issues.map((i) => i.message).join(' ')}</p>}
    </div>
  );
}

function StepList({ steps, target, ctx }: { steps: Step[]; target: Target; ctx: Ctx }) {
  const [dragging, setDragging] = useState(false);
  const contextId = useId();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const nameOf = (id: string | number) => { const s = steps.find((x) => x.id === id); return s ? STEP_META[s.type].label : 'step'; };
  const place = (id: string | number) => `position ${steps.findIndex((x) => x.id === id) + 1} of ${steps.length}`;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${nameOf(active.id)}, ${place(active.id)}.`,
    onDragOver: ({ active, over }) => (over ? `${nameOf(active.id)} is over ${nameOf(over.id)}, ${place(over.id)}.` : undefined),
    onDragEnd: ({ active, over }) => (over ? `Dropped ${nameOf(active.id)} at ${place(over.id)}.` : `Dropped ${nameOf(active.id)}.`),
    onDragCancel: ({ active }) => `Cancelled. ${nameOf(active.id)} is back at ${place(active.id)}.`,
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragging(false);
    if (!over || active.id === over.id) return;
    const from = steps.findIndex((x) => x.id === active.id);
    const to = steps.findIndex((x) => x.id === over.id);
    if (from >= 0 && to >= 0) ctx.reorder(target, from, to);
  };

  return (
    <div>
      {steps.length === 0 && (
        <div className="py-2"><AddMenu onPick={(t) => ctx.add(target, 0, t)} /></div>
      )}
      <DndContext id={contextId} sensors={sensors} collisionDetection={closestCenter} modifiers={[verticalOnly]}
        onDragStart={() => setDragging(true)} onDragEnd={onDragEnd} onDragCancel={() => setDragging(false)}
        accessibility={{ announcements, screenReaderInstructions: { draggable: 'To pick up a step, press space or enter. Use the up and down arrow keys to move it, then press space or enter to drop it. Press escape to cancel.' } }}>
        <SortableContext items={steps.map((x) => x.id)} strategy={verticalListSortingStrategy}>
          {steps.map((s, i) => (
            <div key={s.id}>
              {i > 0 && (
                // While a step is being dragged the connectors keep their space but disappear, so cards slide cleanly past them.
                <div className={cn('transition-opacity duration-150', dragging && 'invisible opacity-0')}>
                  <Connector>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <AddMenu compact label="Add a step here" onPick={(t) => ctx.add(target, i, t)} />
                      {sendsRightAfter(steps, i) && (
                        <button type="button" onClick={() => ctx.add(target, i, 'wait')} title="Without a wait, this step is sent straight after the step above."
                          className="inline-flex h-6 items-center gap-1 rounded-full border border-dashed border-warn/50 bg-surface px-2.5 text-xs font-medium text-warn transition-colors hover:bg-warn-bg">
                          <Clock className="size-3" aria-hidden />No wait. Add a wait
                        </button>
                      )}
                    </div>
                  </Connector>
                </div>
              )}
              <SortableRow id={s.id} label={STEP_META[s.type].label} enabled={steps.length > 1}>
                {(handle) => (s.type === 'wait'
                  ? <WaitRow step={s} index={i} count={steps.length} ctx={ctx} handle={handle} />
                  : <StepCard step={s} index={i} count={steps.length} ctx={ctx} handle={handle} />)}
              </SortableRow>
            </div>
          ))}
        </SortableContext>
      </DndContext>
      {steps.length > 0 && <Connector><AddMenu label="Add a step" onPick={(t) => ctx.add(target, steps.length, t)} /></Connector>}
    </div>
  );
}

/** The draft lives in the page (so the page can save it and test it); this component only edits it. */
export function SequenceBuilder({ steps, setSteps, issues, openId, setOpenId, schedule, trigger, meta, test, templates, whatsapp }: {
  steps: Step[]; setSteps: React.Dispatch<React.SetStateAction<Step[]>>; issues: Issue[]; openId: string | null; setOpenId: (id: string | null) => void;
  /** When messages can go out (from the Settings tab), and a way to jump there to change it. */
  schedule: { text: string; onChange: () => void; timezone: string };
  /** What starts the sequence and which leads may start it. */
  trigger: { value: Trigger; onChange: (t: Trigger) => void; issues: string[] };
  /** The workspace's lists, tags, custom fields and members, for the trigger and filter pickers. */
  meta: Meta;
  test?: TestApi;
  templates?: TemplatesApi;
  whatsapp?: WhatsAppApi;
}) {
  const ctx: Ctx = {
    issues, openId, setOpenId, meta, test, templates, whatsapp,
    add: (t, i, type) => { const s = newStep(type, uid()); setSteps((p) => addStep(p, t, i, s, { waitId: uid() })); setOpenId(s.id); },
    remove: (id) => setSteps((p) => removeStep(p, id)),
    move: (id, d) => setSteps((p) => moveStep(p, id, d)),
    patch: (id, p) => setSteps((s) => updateConfig(s, id, p)),
    setFilter: (id, g) => setSteps((s) => updateFilter(s, id, g)),
    reorder: (t, from, to) => setSteps((p) => reorderStep(p, t, from, to)),
  };

  return (
    <div className="dot-canvas mx-auto rounded-xl border border-line bg-canvas px-4 py-8 sm:px-10">
     <div className="mx-auto max-w-2xl">
      <TriggerCard trigger={trigger.value} onChange={trigger.onChange} issues={trigger.issues} meta={meta} timezone={schedule.timezone} />
      <p className="mt-2 text-center text-xs text-ink-3">
        Messages go out {schedule.text}. <button type="button" onClick={schedule.onChange} className="font-medium text-ink-2 underline hover:text-ink">Change hours</button>
      </p>
      <Connector />
      {steps.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="font-medium">Your sequence is empty</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-ink-2">Use the button below to add your first step: email, a LinkedIn task, WhatsApp or SMS. Each message after the first gets a wait before it (2 days to start) that you can change, and you can add if/else steps so each lead gets the right follow-up.</p>
          <div className="mt-5"><AddMenu onPick={(t) => ctx.add({ parentId: null, lane: 'main' as Lane }, 0, t)} /></div>
        </div>
      ) : (
        <StepList steps={steps} target={{ parentId: null, lane: 'main' }} ctx={ctx} />
      )}
      <p className="mt-8 text-center text-xs text-ink-3">Use Save to keep this draft. Nothing here runs yet: launching a campaign arrives with the workflow engine (milestones M5 and M6).</p>
     </div>
    </div>
  );
}
