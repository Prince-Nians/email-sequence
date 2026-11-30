import { describe, expect, it } from 'vitest';
import { measureSteps, saveCampaignSchema, stepsSchema, type StepInput } from './campaigns';

const email = (id: string): StepInput => ({ id, type: 'email', config: { subject: 'Hi', body: 'Hello' } });
const branch = (id: string, yes: StepInput[], no: StepInput[] = []): StepInput => ({ id, type: 'condition', config: { check: 'replied', value: '' }, yes, no });

describe('campaign draft input', () => {
  it('accepts a sequence with a wait and an if/else, and fills in defaults', () => {
    const r = saveCampaignSchema.parse({ name: '  Welcome series  ', steps: [email('a'), { id: 'w', type: 'wait', config: { amount: '2', unit: 'days' } }, branch('c', [email('b')])] });
    expect(r.name).toBe('Welcome series');
    expect(r.settings).toBeNull();
    expect(r.mailboxId).toBeNull();
    expect(measureSteps(r.steps)).toMatchObject({ count: 4, depth: 2 });
  });

  it('refuses a missing or line-broken name, bad step types and duplicate step ids', () => {
    expect(saveCampaignSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(saveCampaignSchema.safeParse({ name: 'a\nb' }).success).toBe(false);
    expect(stepsSchema.safeParse([{ id: 'x', type: 'teleport', config: {} }]).success).toBe(false);
    expect(stepsSchema.safeParse([email('same'), email('same')]).success).toBe(false);
    expect(stepsSchema.safeParse([{ id: 'bad id!', type: 'stop', config: {} }]).success).toBe(false);
  });

  it('caps the number of steps, how deep branches go, and how big a field can be', () => {
    expect(stepsSchema.safeParse(Array.from({ length: 101 }, (_, i) => email(`e${i}`))).success).toBe(false);
    let deep: StepInput[] = [email('leaf')];
    for (let i = 0; i < 6; i++) deep = [branch(`c${i}`, deep)];
    expect(stepsSchema.safeParse(deep).success).toBe(false); // 7 levels
    expect(stepsSchema.safeParse([{ id: 'big', type: 'email', config: { body: 'x'.repeat(20_001) } }]).success).toBe(false);
    expect(stepsSchema.safeParse([{ id: 'f', type: 'filter', config: {}, filter: { blob: 'x'.repeat(21_000) } }]).success).toBe(false);
  });

  it('validates the schedule and the trigger when they are given', () => {
    const ok = { timezone: 'Asia/Calcutta', days: ['Mon', 'Fri'], startTime: '09:00', endTime: '17:30', dailyLimit: 30, stopOnReply: true, trackOpens: false, trackClicks: false };
    expect(saveCampaignSchema.safeParse({ name: 'x', settings: ok, trigger: { type: 'manual', config: {}, filter: null } }).success).toBe(true);
    expect(saveCampaignSchema.safeParse({ name: 'x', settings: { ...ok, startTime: '9am' } }).success).toBe(false);
    expect(saveCampaignSchema.safeParse({ name: 'x', settings: { ...ok, dailyLimit: 501 } }).success).toBe(false);
    expect(saveCampaignSchema.safeParse({ name: 'x', trigger: { type: 'webhook', config: {}, filter: null } }).success).toBe(false);
  });
});
