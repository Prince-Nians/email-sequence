'use client';

import { AlertCircle, ArrowDown, ArrowUp, ChevronDown, Plus, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label, Select, Textarea } from '@/components/ui/field';
import { cn } from '@/lib/cn';
import { UNCONNECTED } from './channels';
import {
  addStep, CONDITION_OPTIONS, moveStep, newStep, removeStep, uid, updateConfig,
  type Issue, type Lane, type Step, type StepType, type Target,
} from './model';
import { STEP_GROUPS, STEP_META, summarize, TONE_CLASS } from './step-meta';

interface Ctx {
  issues: Issue[];
  openId: string | null;
  setOpenId: (id: string | null) => void;
  add: (t: Target, index: number, type: StepType) => void;
  remove: (id: string) => void;
  move: (id: string, dir: -1 | 1) => void;
  patch: (id: string, p: Record<string, string>) => void;
}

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
          <div><Label htmlFor={fid('s')}>Subject</Label><Input id={fid('s')} value={c.subject} onChange={set('subject')} placeholder="Quick question, {{first_name|there}}" /></div>
          <div>
            <Label htmlFor={fid('b')}>Body</Label>
            <Textarea id={fid('b')} value={c.body} onChange={set('body')} placeholder={'Hi {{first_name|there}},\n\n…'} className="min-h-40" />
            <p className="mt-1.5 text-xs text-ink-3">Variables like {'{{first_name|there}}'} need a fallback after the bar, or the email will not send.</p>
          </div>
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
    case 'whatsapp':
      return (
        <div className="grid gap-3">
          <div><Label htmlFor={fid('m')}>Message</Label><Textarea id={fid('m')} value={c.message} onChange={set('message')} placeholder={'Hi {{first_name|there}}, …'} className="min-h-28" /></div>
          <p className="text-xs text-ink-3">WhatsApp only lets a business start a conversation with a template that WhatsApp has approved. You will pick the template here once a WhatsApp Business number is connected, and only leads who agreed to be messaged are sent to.</p>
        </div>
      );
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

function StepCard({ step, index, count, ctx }: { step: Step; index: number; count: number; ctx: Ctx }) {
  const meta = STEP_META[step.type];
  const open = ctx.openId === step.id;
  const stepIssues = ctx.issues.filter((i) => i.stepId === step.id);
  const Icon = meta.icon;
  return (
    <div className={cn('pop-in rounded-lg border bg-surface shadow-card transition-[border-color,box-shadow] duration-200', open ? 'border-brand-500 shadow-lift' : 'border-line hover:border-line-strong')}>
      <div className="flex items-center gap-3 px-4 py-3">
        <button type="button" aria-expanded={open} onClick={() => ctx.setOpenId(open ? null : step.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg', TONE_CLASS[meta.tone])}><Icon className="size-4" aria-hidden /></span>
          <span className="min-w-0">
            <span className="block whitespace-nowrap font-medium">{meta.label}</span>
            <span className="block truncate text-sm text-ink-2">{summarize(step)}</span>
          </span>
        </button>
        {stepIssues.length > 0 && <Badge tone="warn"><AlertCircle className="size-3" aria-hidden />{stepIssues.length === 1 ? '1 issue' : `${stepIssues.length} issues`}</Badge>}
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

function StepList({ steps, target, ctx }: { steps: Step[]; target: Target; ctx: Ctx }) {
  return (
    <div>
      {steps.length === 0 && (
        <div className="py-2"><AddMenu onPick={(t) => ctx.add(target, 0, t)} /></div>
      )}
      {steps.map((s, i) => (
        <div key={s.id}>
          {i > 0 && <Connector><AddMenu compact label="Add a step here" onPick={(t) => ctx.add(target, i, t)} /></Connector>}
          <StepCard step={s} index={i} count={steps.length} ctx={ctx} />
        </div>
      ))}
      {steps.length > 0 && <Connector><AddMenu label="Add a step" onPick={(t) => ctx.add(target, steps.length, t)} /></Connector>}
    </div>
  );
}

/** The draft lives in the page (so the channel bar can add steps too); this component only edits it. */
export function SequenceBuilder({ steps, setSteps, issues, openId, setOpenId }: {
  steps: Step[]; setSteps: React.Dispatch<React.SetStateAction<Step[]>>; issues: Issue[]; openId: string | null; setOpenId: (id: string | null) => void;
}) {
  const ctx: Ctx = {
    issues, openId, setOpenId,
    add: (t, i, type) => { const s = newStep(type, uid()); setSteps((p) => addStep(p, t, i, s)); setOpenId(s.id); },
    remove: (id) => setSteps((p) => removeStep(p, id)),
    move: (id, d) => setSteps((p) => moveStep(p, id, d)),
    patch: (id, p) => setSteps((s) => updateConfig(s, id, p)),
  };

  return (
    <div className="dot-canvas mx-auto rounded-xl border border-line bg-canvas px-4 py-8 sm:px-10">
     <div className="mx-auto max-w-2xl">
      <div className="mb-1 flex justify-center"><Badge tone="brand" className="gap-2 px-3 py-1"><span className="relative flex size-2"><span className="absolute inset-0 rounded-full bg-brand-600" style={{ animation: 'ring-pulse 1.8s ease-out infinite' }} /><span className="relative size-2 rounded-full bg-brand-600" /></span>Lead enters the sequence</Badge></div>
      {steps.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="font-medium">Your sequence is empty</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-ink-2">Choose a channel at the top of the page, or use the button below, then add waits and if/else steps so each lead gets the right follow-up.</p>
          <div className="mt-5"><AddMenu onPick={(t) => ctx.add({ parentId: null, lane: 'main' as Lane }, 0, t)} /></div>
        </div>
      ) : (
        <><Connector /><StepList steps={steps} target={{ parentId: null, lane: 'main' }} ctx={ctx} /></>
      )}
      <p className="mt-8 text-center text-xs text-ink-3">This draft lives in your browser tab only. Saving and publishing arrive with the campaign API (milestone M6).</p>
     </div>
    </div>
  );
}
