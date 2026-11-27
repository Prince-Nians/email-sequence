import { Bell, Clock, GitBranch, Linkedin, Mail, OctagonX, PenLine, Tag, Webhook, type LucideIcon } from 'lucide-react';
import type { Step, StepType } from './model';

export type Tone = 'brand' | 'warn' | 'info' | 'ok' | 'neutral' | 'danger';
export const TONE_CLASS: Record<Tone, string> = {
  brand: 'bg-brand-50 text-brand-700',
  warn: 'bg-warn-bg text-warn',
  info: 'bg-info-bg text-info',
  ok: 'bg-ok-bg text-ok',
  neutral: 'bg-sunken text-ink-2',
  danger: 'bg-danger-bg text-danger',
};

export const STEP_META: Record<StepType, { label: string; icon: LucideIcon; group: string; hint: string; tone: Tone }> = {
  email: { label: 'Send email', icon: Mail, group: 'Actions', hint: 'Sent from one of the campaign mailboxes', tone: 'brand' },
  wait: { label: 'Wait', icon: Clock, group: 'Actions', hint: 'Pause before the next step', tone: 'warn' },
  condition: { label: 'If / else', icon: GitBranch, group: 'Logic', hint: 'Send leads down different paths', tone: 'info' },
  tag: { label: 'Add tag', icon: Tag, group: 'Lead updates', hint: 'Label the lead', tone: 'ok' },
  field: { label: 'Update field', icon: PenLine, group: 'Lead updates', hint: 'Set a lead field value', tone: 'ok' },
  webhook: { label: 'Call webhook', icon: Webhook, group: 'Connections', hint: 'Send lead data to another app', tone: 'neutral' },
  notify: { label: 'Notify team', icon: Bell, group: 'Connections', hint: 'Create an in-app notification', tone: 'neutral' },
  linkedin_task: { label: 'LinkedIn task', icon: Linkedin, group: 'Manual tasks', hint: 'A person does it, nothing is automated', tone: 'info' },
  stop: { label: 'End sequence', icon: OctagonX, group: 'Logic', hint: 'Stop this lead here', tone: 'danger' },
};

export const STEP_GROUPS = ['Actions', 'Logic', 'Lead updates', 'Connections', 'Manual tasks'];

export function summarize(s: Step): string {
  const c = s.config;
  switch (s.type) {
    case 'email': return c.subject?.trim() || 'No subject yet';
    case 'wait': return `${c.amount} ${Number(c.amount) === 1 ? (c.unit ?? '').replace(/s$/, '') : c.unit}`;
    case 'condition': return 'Branches the sequence';
    case 'tag': return c.tag?.trim() || 'No tag yet';
    case 'field': return c.field?.trim() ? `${c.field} = ${c.value}` : 'No field yet';
    case 'webhook': return c.url?.trim() || 'No URL yet';
    case 'notify': return c.message?.trim() || 'No message yet';
    case 'linkedin_task': return (c.action ?? '').replace(/_/g, ' ');
    case 'stop': return 'Lead leaves the sequence';
  }
}
