import { LEAD_STATUSES, STATUS_LABELS } from '@niansmail/shared';
import { Clock, Hand, ListPlus, PenLine, Tag, UserCheck, type LucideIcon } from 'lucide-react';
import { describe, fromCondition, toCondition, type CustomFieldDef, type UiGroup } from '@/features/leads/filter-model';

/**
 * What starts the sequence for a lead (the trigger), and who is allowed to start it (the entry filter).
 * Both are part of the draft in the browser for now; running them is the workflow engine (M5) and saving is M6.
 * Only triggers whose source exists in NiansMail are offered. The others are listed as not available, with the reason.
 */
export type TriggerType = 'manual' | 'list_added' | 'tag_added' | 'status_changed' | 'field_updated' | 'scheduled';

export interface Trigger {
  type: TriggerType;
  /** Per type: list_added { listId }, tag_added { tag }, status_changed { status }, field_updated { field, value }, scheduled { date, time }. */
  config: Record<string, string>;
  /** Leads who do not match are not started. Empty means every lead. */
  filter: UiGroup;
}

export const TRIGGER_ORDER: TriggerType[] = ['manual', 'list_added', 'tag_added', 'status_changed', 'field_updated', 'scheduled'];

export const TRIGGERS: Record<TriggerType, { label: string; icon: LucideIcon; group: string; help: string }> = {
  manual: { label: 'Leads I add to this campaign', icon: Hand, group: 'Start by hand', help: 'You choose the leads from your lists and segments in the Leads tab. Each one starts at the first step.' },
  list_added: { label: 'A lead is added to a list', icon: ListPlus, group: 'When a lead changes', help: 'Leads added to this list after the campaign goes live start the sequence. Leads already in it do not.' },
  tag_added: { label: 'A tag is added to a lead', icon: Tag, group: 'When a lead changes', help: 'Starts the sequence the moment a lead gets this tag.' },
  status_changed: { label: 'A lead\'s status changes', icon: UserCheck, group: 'When a lead changes', help: 'Starts the sequence when a lead\'s status becomes this value, for example Interested.' },
  field_updated: { label: 'A custom field is updated', icon: PenLine, group: 'When a lead changes', help: 'Starts the sequence when this custom field changes. Add a value to start only when it becomes that value.' },
  scheduled: { label: 'On a date and time', icon: Clock, group: 'On a schedule', help: 'Starts the sequence for the leads you added, at this time in the campaign time zone (Settings tab).' },
};

/** Triggers people ask for that cannot work yet, and why. Shown greyed out so nobody thinks they exist. */
export const UNAVAILABLE_TRIGGERS = [
  { label: 'A webhook is received', why: 'needs a public endpoint, which arrives with the workflow engine' },
  { label: 'A meeting is booked', why: 'needs a calendar connection, which is not built' },
] as const;

export function defaultTrigger(): Trigger {
  return { type: 'manual', config: {}, filter: fromCondition(null) };
}

/** Switching type clears the settings of the old one (a list id means nothing for a tag trigger). The filter stays. */
export function setTriggerType(t: Trigger, type: TriggerType): Trigger {
  return { ...t, type, config: type === 'scheduled' ? { date: '', time: '09:00' } : {} };
}

/** Today's date (YYYY-MM-DD) in a time zone, so "a date in the past" is judged where the campaign runs. */
export function todayIn(timeZone: string, now = new Date()): string {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now); }
  catch { return now.toISOString().slice(0, 10); }
}

export function validateTrigger(t: Trigger, today: string): string[] {
  const c = t.config;
  switch (t.type) {
    case 'manual': return [];
    case 'list_added': return c.listId ? [] : ['Choose the list.'];
    case 'tag_added': return c.tag ? [] : ['Choose the tag.'];
    case 'status_changed': return c.status ? [] : ['Choose the status.'];
    case 'field_updated': return c.field ? [] : ['Choose the custom field.'];
    case 'scheduled': {
      if (!c.date) return ['Choose the start date.'];
      if (!c.time) return ['Choose the start time.'];
      return c.date < today ? ['Choose a date that is today or later.'] : [];
    }
  }
}

export interface TriggerLookups {
  lists: { id: string; name: string }[];
  customFields: CustomFieldDef[];
  timezone: string;
}

/** One plain sentence for the collapsed card. */
export function describeTrigger(t: Trigger, l: TriggerLookups): string {
  const c = t.config;
  switch (t.type) {
    case 'manual': return 'Leads you add to this campaign';
    case 'list_added': return c.listId ? `A lead is added to the list ${l.lists.find((x) => x.id === c.listId)?.name ?? '(deleted list)'}` : 'A lead is added to a list (choose which)';
    case 'tag_added': return c.tag ? `The tag ${c.tag} is added to a lead` : 'A tag is added to a lead (choose which)';
    case 'status_changed': return c.status ? `A lead's status changes to ${STATUS_LABELS[c.status as (typeof LEAD_STATUSES)[number]] ?? c.status}` : 'A lead\'s status changes (choose to what)';
    case 'field_updated': {
      if (!c.field) return 'A custom field is updated (choose which)';
      const name = l.customFields.find((x) => x.key === c.field)?.label ?? c.field;
      return c.value ? `${name} changes to ${c.value}` : `${name} is updated`;
    }
    case 'scheduled': return c.date ? `On ${c.date} at ${c.time || '09:00'} (${l.timezone})` : 'On a date and time (choose when)';
  }
}

/** The entry filter in words, or "Any lead" while no condition is filled in. */
export function describeEntryFilter(t: Trigger, custom: CustomFieldDef[]): string {
  const cond = toCondition(t.filter);
  return cond ? describe(cond, custom) : 'Any lead';
}
