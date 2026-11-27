/**
 * Client-side draft model for the sequence builder. Mirrors the executable graph in
 * WORKFLOW_ENGINE.md as a tree (steps + if/else lanes). Persisting and publishing it is M5/M6;
 * until then it lives in memory only.
 */
export type StepType =
  | 'email' | 'wait' | 'condition' | 'tag' | 'field' | 'webhook' | 'notify' | 'linkedin_task' | 'whatsapp' | 'sms' | 'stop';

export type Lane = 'main' | 'yes' | 'no';
export interface Step {
  id: string;
  type: StepType;
  config: Record<string, string>;
  yes?: Step[];
  no?: Step[];
}
export interface Target { parentId: string | null; lane: Lane }

export const CONDITION_OPTIONS = [
  { value: 'replied', label: 'Lead replied' },
  { value: 'opened', label: 'Email was opened' },
  { value: 'clicked', label: 'Link was clicked' },
  { value: 'bounced', label: 'Email bounced' },
  { value: 'has_tag', label: 'Lead has a tag' },
  { value: 'field', label: 'Lead field matches' },
] as const;

let counter = 0;
/** A fresh id for a draft step. */
export const uid = () => `s${Date.now().toString(36)}${(counter++).toString(36)}`;

export function newStep(type: StepType, id: string): Step {
  const defaults: Record<StepType, Record<string, string>> = {
    email: { subject: '', body: '' },
    wait: { amount: '2', unit: 'days' },
    condition: { check: 'replied', value: '' },
    tag: { tag: '' },
    field: { field: '', value: '' },
    webhook: { url: '' },
    notify: { message: '' },
    linkedin_task: { action: 'view_profile', note: '' },
    whatsapp: { message: '' },
    sms: { message: '' },
    stop: {},
  };
  const step: Step = { id, type, config: { ...defaults[type] } };
  if (type === 'condition') { step.yes = []; step.no = []; }
  return step;
}

const getLane = (s: Step, lane: Lane): Step[] => (lane === 'yes' ? s.yes ?? [] : s.no ?? []);

function mapLane(steps: Step[], t: Target, fn: (list: Step[]) => Step[]): Step[] {
  if (t.parentId === null) return t.lane === 'main' ? fn(steps) : steps;
  return steps.map((s) => {
    if (s.id === t.parentId && t.lane !== 'main') return { ...s, [t.lane]: fn(getLane(s, t.lane)) };
    return recurse(s, (list) => mapLane(list, t, fn));
  });
}
function recurse(s: Step, fn: (list: Step[]) => Step[]): Step {
  if (s.type !== 'condition') return s;
  return { ...s, yes: fn(s.yes ?? []), no: fn(s.no ?? []) };
}

export function addStep(steps: Step[], target: Target, index: number, step: Step): Step[] {
  return mapLane(steps, target, (list) => [...list.slice(0, index), step, ...list.slice(index)]);
}
export function removeStep(steps: Step[], id: string): Step[] {
  return steps.filter((s) => s.id !== id).map((s) => recurse(s, (l) => removeStep(l, id)));
}
export function moveStep(steps: Step[], id: string, dir: -1 | 1): Step[] {
  const i = steps.findIndex((s) => s.id === id);
  if (i >= 0) {
    const j = i + dir;
    if (j < 0 || j >= steps.length) return steps;
    const next = [...steps];
    [next[i], next[j]] = [next[j] as Step, next[i] as Step];
    return next;
  }
  return steps.map((s) => recurse(s, (l) => moveStep(l, id, dir)));
}
export function updateConfig(steps: Step[], id: string, patch: Record<string, string>): Step[] {
  return steps.map((s) =>
    s.id === id ? { ...s, config: { ...s.config, ...patch } } : recurse(s, (l) => updateConfig(l, id, patch)),
  );
}

export function countSteps(steps: Step[]): number {
  return steps.reduce((n, s) => n + 1 + countSteps(s.yes ?? []) + countSteps(s.no ?? []), 0);
}

export interface Issue { stepId: string; message: string }
const VARIABLE = /\{\{\s*([a-z_.]+)(?:\|[^}]*)?\s*\}\}/gi;

/** Variables used without a fallback (`{{first_name|there}}`) would block sending. */
export function variablesWithoutFallback(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(/\{\{\s*([a-z_.]+)\s*(\|[^}]*)?\}\}/gi)) if (!m[2]) found.push(m[1] as string);
  return found;
}
export { VARIABLE };

/**
 * `unconnected` maps a step type to the message shown when its channel cannot send yet (for example WhatsApp before a
 * business number is connected). Such a step can be drafted, but it is reported so nobody thinks it will run.
 */
export function validate(steps: Step[], opts: { unconnected?: Partial<Record<StepType, string>> } = {}): Issue[] {
  const issues: Issue[] = [];
  const walk = (list: Step[]) => {
    for (const s of list) {
      const c = s.config;
      const blocked = opts.unconnected?.[s.type];
      if (blocked) issues.push({ stepId: s.id, message: blocked });
      if (s.type === 'email') {
        if (!c.subject?.trim()) issues.push({ stepId: s.id, message: 'Add a subject line.' });
        if (!c.body?.trim()) issues.push({ stepId: s.id, message: 'Write the email body.' });
        const missing = variablesWithoutFallback(`${c.subject} ${c.body}`);
        if (missing.length) issues.push({ stepId: s.id, message: `Add a fallback for ${[...new Set(missing)].join(', ')}, like {{first_name|there}}.` });
      }
      if ((s.type === 'whatsapp' || s.type === 'sms') && !c.message?.trim()) issues.push({ stepId: s.id, message: 'Write the message.' });
      if (s.type === 'wait' && !(Number(c.amount) > 0)) issues.push({ stepId: s.id, message: 'Enter a wait time above zero.' });
      if (s.type === 'tag' && !c.tag?.trim()) issues.push({ stepId: s.id, message: 'Enter a tag name.' });
      if (s.type === 'webhook' && !/^https:\/\//.test(c.url ?? '')) issues.push({ stepId: s.id, message: 'Enter an https:// webhook URL.' });
      if (s.type === 'condition') {
        if (!(s.yes?.length || s.no?.length)) issues.push({ stepId: s.id, message: 'Add a step to at least one branch.' });
        walk(s.yes ?? []); walk(s.no ?? []);
      }
    }
  };
  walk(steps);
  return issues;
}
