import { describe, expect, it } from 'vitest';
import { addStep, countSteps, moveStep, newStep, removeStep, uid, updateConfig, validate } from './model';

const main = { parentId: null, lane: 'main' } as const;

describe('sequence model', () => {
  it('adds steps at an index and moves them', () => {
    let s = addStep([], main, 0, newStep('email', 'a'));
    s = addStep(s, main, 1, newStep('wait', 'b'));
    s = addStep(s, main, 1, newStep('tag', 'c'));
    expect(s.map((x) => x.id)).toEqual(['a', 'c', 'b']);
    expect(moveStep(s, 'b', -1).map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(moveStep(s, 'a', -1).map((x) => x.id)).toEqual(['a', 'c', 'b']);
  });

  it('adds into and edits inside nested if/else lanes without mutating input', () => {
    const base = [newStep('condition', 'cond')];
    const next = addStep(base, { parentId: 'cond', lane: 'yes' }, 0, newStep('stop', 'stop1'));
    expect(base[0]?.yes).toEqual([]);
    expect(next[0]?.yes?.map((x) => x.id)).toEqual(['stop1']);
    const edited = updateConfig(addStep(next, { parentId: 'cond', lane: 'no' }, 0, newStep('wait', 'w')), 'w', { amount: '5' });
    expect(edited[0]?.no?.[0]?.config.amount).toBe('5');
    expect(countSteps(edited)).toBe(3);
  });

  it('removes a step from any depth', () => {
    const s = addStep([newStep('condition', 'c')], { parentId: 'c', lane: 'no' }, 0, newStep('tag', 't'));
    expect(countSteps(removeStep(s, 't'))).toBe(1);
    expect(removeStep(s, 'c')).toEqual([]);
  });

  it('validates required fields and variable fallbacks', () => {
    const e = updateConfig([newStep('email', 'e')], 'e', { subject: 'Hi {{first_name}}', body: 'Hello {{first_name|there}} from {{company}}' });
    const msgs = validate(e).map((i) => i.message);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toContain('first_name');
    expect(msgs[0]).toContain('company');
    expect(validate([newStep('email', 'x')])).toHaveLength(2);
    expect(validate([newStep('condition', 'c')])[0]?.message).toMatch(/branch/);
    expect(validate([newStep('webhook', 'w')])).toHaveLength(1);
  });

  it('validates WhatsApp and SMS steps and reports steps whose channel cannot send yet', () => {
    expect(validate([newStep('whatsapp', 'w')]).map((i) => i.message)).toEqual(['Write the message.']);
    expect(validate([newStep('sms', 's')]).map((i) => i.message)).toEqual(['Write the message.']);
    const filled = updateConfig([newStep('sms', 's')], 's', { message: 'Hi {{first_name|there}}' });
    expect(validate(filled)).toEqual([]);
    const blocked = validate(filled, { unconnected: { sms: 'SMS is not connected yet.' } });
    expect(blocked).toEqual([{ stepId: 's', message: 'SMS is not connected yet.' }]);
    // Other channels are not affected by another channel's message.
    expect(validate([newStep('wait', 'x')], { unconnected: { sms: 'nope' } })).toEqual([]);
  });

  it('reports an unconnected step even inside an if/else branch', () => {
    const tree = addStep([newStep('condition', 'c')], { parentId: 'c', lane: 'yes' }, 0, updateConfig([newStep('whatsapp', 'w')], 'w', { message: 'Hi' })[0]!);
    const issues = validate(tree, { unconnected: { whatsapp: 'not connected' } });
    expect(issues.map((i) => i.stepId)).toContain('w');
  });

  it('gives every new step a distinct id', () => {
    expect(uid()).not.toBe(uid());
  });
});
