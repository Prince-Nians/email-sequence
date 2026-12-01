/**
 * Client-side draft model for the sequence builder. Mirrors the executable graph in
 * WORKFLOW_ENGINE.md as a tree (steps + if/else lanes). Persisting and publishing it is M5/M6;
 * until then it lives in memory only.
 */
import { bracketPlaceholders, parseTemplateVariables, templateProblems } from '@niansmail/shared';
import { fromCondition, newRule, toCondition, type UiGroup } from '@/features/leads/filter-model';

export type StepType =
  | 'email' | 'wait' | 'condition' | 'filter' | 'tag' | 'field' | 'webhook' | 'notify' | 'linkedin_task' | 'whatsapp' | 'sms' | 'stop';

export type Lane = 'main' | 'yes' | 'no';
export interface Step {
  id: string;
  type: StepType;
  config: Record<string, string>;
  /** Only on a `filter` step: the conditions a lead must match to carry on. Others leave the sequence there. */
  filter?: UiGroup;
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

/**
 * A WhatsApp step sends an approved template, or plain text (which WhatsApp accepts only inside the 24 hours after the person
 * last wrote to the business). Drafts saved before templates existed hold only a message, which is plain text.
 */
export const whatsappMode = (c: Record<string, string>): 'template' | 'text' => (c.mode === 'template' ? 'template' : c.mode === 'text' ? 'text' : c.message?.trim() ? 'text' : 'template');

/** Whether any step, including inside if/else branches, is of this type. */
export function hasStepType(steps: Step[], type: StepType): boolean {
  return steps.some((s) => s.type === type || hasStepType(s.yes ?? [], type) || hasStepType(s.no ?? [], type));
}

let counter = 0;
/** A fresh id for a draft step. */
export const uid = () => `s${Date.now().toString(36)}${(counter++).toString(36)}`;

export function newStep(type: StepType, id: string): Step {
  const defaults: Record<StepType, Record<string, string>> = {
    email: { subject: '', body: '' },
    wait: { amount: '2', unit: 'days' },
    condition: { check: 'replied', value: '' },
    filter: {},
    tag: { tag: '' },
    field: { field: '', value: '' },
    webhook: { url: '' },
    notify: { message: '' },
    linkedin_task: { action: 'view_profile', note: '' },
    whatsapp: { mode: 'template', templateName: '', templateLanguage: 'en', variables: '', message: '' },
    sms: { message: '' },
    stop: {},
  };
  const step: Step = { id, type, config: { ...defaults[type] } };
  if (type === 'condition') { step.yes = []; step.no = []; }
  if (type === 'filter') { const root = fromCondition(null); root.children = [newRule()]; step.filter = root; }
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

/** The steps that contact a lead. Each is sent after a pause from the step before it, so the builder offers a wait. */
export const CONTACT_STEPS: readonly StepType[] = ['email', 'linkedin_task', 'whatsapp', 'sms'];

/** True when `list[index]` would send straight after another step, with no wait between them. */
export function sendsRightAfter(list: Step[], index: number): boolean {
  const here = list[index];
  const before = list[index - 1];
  return !!here && !!before && CONTACT_STEPS.includes(here.type) && before.type !== 'wait';
}

/**
 * Adds `step` at `index`. With `waitId`, a contact step that would otherwise go out straight after another step is
 * preceded by a default wait (2 days) with that id, so a second email is never silently sent the moment the first one is.
 * The first step of a lane gets no wait, and neither does a step that already follows a wait.
 */
export function addStep(steps: Step[], target: Target, index: number, step: Step, opts: { waitId?: string } = {}): Step[] {
  return mapLane(steps, target, (list) => {
    const before = list[index - 1];
    const wait = opts.waitId && CONTACT_STEPS.includes(step.type) && before && before.type !== 'wait' ? [newStep('wait', opts.waitId)] : [];
    return [...list.slice(0, index), ...wait, step, ...list.slice(index)];
  });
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
/** Moves the step at `from` to `to` within one lane (a drag-and-drop reorder). Other lanes are untouched. */
export function reorderStep(steps: Step[], target: Target, from: number, to: number): Step[] {
  return mapLane(steps, target, (list) => {
    if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
    const next = [...list];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved as Step);
    return next;
  });
}
export function updateFilter(steps: Step[], id: string, filter: UiGroup): Step[] {
  return steps.map((s) => (s.id === id ? { ...s, filter } : recurse(s, (l) => updateFilter(l, id, filter))));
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
/** Variables used without a fallback (`{{first_name|there}}`) would block sending. Same rule the server applies. */
export function variablesWithoutFallback(text: string): string[] {
  return templateProblems(text).missingFallback;
}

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
        const problems = templateProblems(`${c.subject} ${c.body}`);
        if (problems.missingFallback.length) issues.push({ stepId: s.id, message: `Add a fallback for ${problems.missingFallback.join(', ')}, like {{first_name|there}}.` });
        const prompts = bracketPlaceholders(`${c.subject} ${c.body}`);
        if (prompts.length) issues.push({ stepId: s.id, message: `Replace ${prompts.join(', ')} with your own words before sending.` });
        if (problems.unknown.length) issues.push({ stepId: s.id, message: `${problems.unknown.map((n) => `{{${n}}}`).join(', ')} ${problems.unknown.length === 1 ? 'is not a variable' : 'are not variables'}. Use ones like {{first_name|there}} or {{company|your company}}.` });
      }
      if (s.type === 'sms' && !c.message?.trim()) issues.push({ stepId: s.id, message: 'Write the message.' });
      if (s.type === 'whatsapp') {
        if (whatsappMode(c) === 'template') {
          if (!c.templateName?.trim()) issues.push({ stepId: s.id, message: 'Choose the template to send.' });
          const { problems } = parseTemplateVariables(c.variables);
          if (problems.length) issues.push({ stepId: s.id, message: problems[0]! });
        } else if (!c.message?.trim()) issues.push({ stepId: s.id, message: 'Write the message.' });
      }
      if (s.type === 'wait' && !(Number(c.amount) > 0)) issues.push({ stepId: s.id, message: 'Enter a wait time above zero.' });
      if (s.type === 'filter' && !(s.filter && toCondition(s.filter))) issues.push({ stepId: s.id, message: 'Fill in at least one condition for leads to match.' });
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
