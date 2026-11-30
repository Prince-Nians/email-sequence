import { describe, expect, it } from 'vitest';
import { newRule } from '@/features/leads/filter-model';
import {
  defaultTrigger, describeEntryFilter, describeTrigger, setTriggerType, todayIn, TRIGGER_ORDER, TRIGGERS, UNAVAILABLE_TRIGGERS, validateTrigger,
  type Trigger,
} from './trigger';

const lookups = { lists: [{ id: 'l1', name: 'Q4 targets' }], customFields: [{ key: 'plan', label: 'Plan', type: 'text' as const }], timezone: 'Asia/Calcutta' };
const TODAY = '2026-12-01';

describe('campaign trigger', () => {
  it('starts as "leads I add", which needs nothing more to be valid', () => {
    const t = defaultTrigger();
    expect(t.type).toBe('manual');
    expect(validateTrigger(t, TODAY)).toEqual([]);
    expect(describeTrigger(t, lookups)).toBe('Leads you add to this campaign');
    expect(describeEntryFilter(t, [])).toBe('Any lead');
  });

  it('offers only triggers it can explain, and lists the unavailable ones with a reason', () => {
    for (const type of TRIGGER_ORDER) expect(TRIGGERS[type].help.length).toBeGreaterThan(10);
    expect(UNAVAILABLE_TRIGGERS.map((u) => u.label)).toEqual(['A webhook is received', 'A meeting is booked']);
    for (const u of UNAVAILABLE_TRIGGERS) expect(u.why).toBeTruthy();
  });

  it('asks for what each trigger needs before it is valid', () => {
    const t = (type: Trigger['type'], config: Record<string, string> = {}): Trigger => ({ ...defaultTrigger(), type, config });
    expect(validateTrigger(t('list_added'), TODAY)).toEqual(['Choose the list.']);
    expect(validateTrigger(t('list_added', { listId: 'l1' }), TODAY)).toEqual([]);
    expect(validateTrigger(t('tag_added'), TODAY)).toEqual(['Choose the tag.']);
    expect(validateTrigger(t('status_changed'), TODAY)).toEqual(['Choose the status.']);
    expect(validateTrigger(t('field_updated'), TODAY)).toEqual(['Choose the custom field.']);
    expect(validateTrigger(t('field_updated', { field: 'plan' }), TODAY)).toEqual([]); // the new value is optional
  });

  it('checks a scheduled start: a date and a time are needed, and the date cannot be in the past', () => {
    const s = (config: Record<string, string>): Trigger => ({ ...defaultTrigger(), type: 'scheduled', config });
    expect(validateTrigger(s({ date: '', time: '09:00' }), TODAY)).toEqual(['Choose the start date.']);
    expect(validateTrigger(s({ date: '2026-12-05', time: '' }), TODAY)).toEqual(['Choose the start time.']);
    expect(validateTrigger(s({ date: '2026-11-30', time: '09:00' }), TODAY)).toEqual(['Choose a date that is today or later.']);
    expect(validateTrigger(s({ date: TODAY, time: '09:00' }), TODAY)).toEqual([]);
    expect(validateTrigger(s({ date: '2027-01-01', time: '09:00' }), TODAY)).toEqual([]);
  });

  it('judges "today" in the campaign time zone, not the browser\'s', () => {
    const instant = new Date('2026-12-01T22:30:00Z'); // 14:30 on 1 December in Los Angeles
    expect(todayIn('Asia/Calcutta', new Date('2026-12-01T20:00:00Z'))).toBe('2026-12-02');
    expect(todayIn('America/Los_Angeles', instant)).toBe('2026-12-01');
    expect(todayIn('Not/AZone', instant)).toBe('2026-12-01'); // an unknown zone falls back instead of throwing
  });

  it('clears the old settings when the type changes, and keeps the filter', () => {
    const base: Trigger = { ...defaultTrigger(), type: 'list_added', config: { listId: 'l1' } };
    base.filter.children = [{ ...newRule('company'), value: 'Acme' }];
    const next = setTriggerType(base, 'tag_added');
    expect(next.config).toEqual({});
    expect(next.filter).toBe(base.filter);
    expect(setTriggerType(base, 'scheduled').config).toEqual({ date: '', time: '09:00' });
  });

  it('describes each trigger in a sentence using real list and field names', () => {
    const t = (type: Trigger['type'], config: Record<string, string>): Trigger => ({ ...defaultTrigger(), type, config });
    expect(describeTrigger(t('list_added', { listId: 'l1' }), lookups)).toBe('A lead is added to the list Q4 targets');
    expect(describeTrigger(t('list_added', { listId: 'gone' }), lookups)).toContain('deleted list');
    expect(describeTrigger(t('list_added', {}), lookups)).toContain('choose which');
    expect(describeTrigger(t('tag_added', { tag: 'vip' }), lookups)).toBe('The tag vip is added to a lead');
    expect(describeTrigger(t('status_changed', { status: 'interested' }), lookups)).toBe('A lead\'s status changes to Interested');
    expect(describeTrigger(t('field_updated', { field: 'plan' }), lookups)).toBe('Plan is updated');
    expect(describeTrigger(t('field_updated', { field: 'plan', value: 'pro' }), lookups)).toBe('Plan changes to pro');
    expect(describeTrigger(t('scheduled', { date: '2026-12-05', time: '10:30' }), lookups)).toBe('On 2026-12-05 at 10:30 (Asia/Calcutta)');
  });

  it('describes the entry filter, ignoring conditions that are not filled in yet', () => {
    const t = defaultTrigger();
    t.filter.children = [newRule('country')]; // empty value: not counted
    expect(describeEntryFilter(t, [])).toBe('Any lead');
    t.filter.children = [{ ...newRule('country'), operator: 'equals', value: 'India' }];
    expect(describeEntryFilter(t, [])).toBe('Country is India');
  });
});
