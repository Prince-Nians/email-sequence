import { describe, expect, it } from 'vitest';
import { newRule } from '@/features/leads/filter-model';
import { addStep, countSteps, hasStepType, moveStep, newStep, removeStep, reorderStep, sendsRightAfter, uid, updateConfig, updateFilter, validate, whatsappMode } from './model';
import { summarize } from './step-meta';

const main = { parentId: null, lane: 'main' } as const;

describe('timing between steps', () => {
  const types = (list: { type: string }[]) => list.map((s) => s.type);

  it('puts a 2-day wait before a second message, so it is not sent the moment the first one is', () => {
    let s = addStep([], main, 0, newStep('email', 'e1'), { waitId: 'w1' });
    expect(types(s)).toEqual(['email']); // the first step has nothing to wait for
    s = addStep(s, main, 1, newStep('email', 'e2'), { waitId: 'w2' });
    expect(s.map((x) => x.id)).toEqual(['e1', 'w2', 'e2']);
    expect(s[1]?.config).toEqual({ amount: '2', unit: 'days' });
  });

  it('adds no wait after a wait, before a non-message step, or when no wait id is given', () => {
    const afterWait = addStep([newStep('email', 'e1'), newStep('wait', 'w')], main, 2, newStep('sms', 's'), { waitId: 'x' });
    expect(afterWait.map((x) => x.id)).toEqual(['e1', 'w', 's']);
    const tag = addStep([newStep('email', 'e1')], main, 1, newStep('tag', 't'), { waitId: 'x' });
    expect(types(tag)).toEqual(['email', 'tag']);
    const plain = addStep([newStep('email', 'e1')], main, 1, newStep('email', 'e2'));
    expect(types(plain)).toEqual(['email', 'email']);
  });

  it('does this for every channel that contacts a lead', () => {
    for (const t of ['email', 'linkedin_task', 'whatsapp', 'sms'] as const) {
      const s = addStep([newStep('email', 'first')], main, 1, newStep(t, 'next'), { waitId: 'w' });
      expect(types(s)).toEqual(['email', 'wait', t]);
    }
  });

  it('inserts the wait only before the new step when adding in the middle', () => {
    const s = addStep([newStep('email', 'a'), newStep('wait', 'wa'), newStep('email', 'b')], main, 1, newStep('linkedin_task', 'li'), { waitId: 'w' });
    expect(s.map((x) => x.id)).toEqual(['a', 'w', 'li', 'wa', 'b']);
  });

  it('works inside if/else branches: nothing before the first step of a branch, a wait before the second', () => {
    const yes = { parentId: 'c', lane: 'yes' } as const;
    let s = addStep([newStep('condition', 'c')], yes, 0, newStep('email', 'e1'), { waitId: 'w1' });
    s = addStep(s, yes, 1, newStep('email', 'e2'), { waitId: 'w2' });
    expect(s[0]?.yes?.map((x) => x.id)).toEqual(['e1', 'w2', 'e2']);
    expect(s[0]?.no).toEqual([]);
  });

  it('flags a message that would be sent straight after another step, and not one that follows a wait', () => {
    const list = [newStep('email', 'a'), newStep('email', 'b'), newStep('wait', 'w'), newStep('sms', 's'), newStep('tag', 't')];
    expect(sendsRightAfter(list, 0)).toBe(false); // nothing before it
    expect(sendsRightAfter(list, 1)).toBe(true);
    expect(sendsRightAfter(list, 3)).toBe(false); // follows a wait
    expect(sendsRightAfter(list, 4)).toBe(false); // a tag is instant, not a message
    expect(sendsRightAfter(list, 9)).toBe(false);
  });

  it('reports a wait of zero as something to fix', () => {
    expect(validate([newStep('email', 'e'), { ...newStep('wait', 'w'), config: { amount: '0', unit: 'days' } }]).some((i) => i.stepId === 'w')).toBe(true);
  });
});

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

  it('flags a variable that does not exist, as well as one without a fallback', () => {
    const e = updateConfig([newStep('email', 'e')], 'e', { subject: 'Hi {{nickname|x}}', body: 'Hello {{first_name}}' });
    const msgs = validate(e).map((i) => i.message);
    expect(msgs).toHaveLength(2);
    expect(msgs.join(' ')).toMatch(/Add a fallback for first_name/);
    expect(msgs.join(' ')).toMatch(/\{\{nickname\}\} is not a variable/);
    expect(validate(updateConfig([newStep('email', 'e')], 'e', { subject: 'Hi {{custom.plan|x}}', body: 'Hello {{company|there}}' }))).toEqual([]);
  });

  it('flags [bracketed prompts] left over from a template, so a form letter is not sent', () => {
    const e = updateConfig([newStep('email', 'e')], 'e', { subject: 'About [the problem you solve]', body: 'Hi {{first_name|there}}, I help [what you do].\n\n[Your name]' });
    const msgs = validate(e).map((i) => i.message);
    expect(msgs).toEqual(['Replace [the problem you solve], [what you do], [Your name] with your own words before sending.']);
    expect(validate(updateConfig([newStep('email', 'e')], 'e', { subject: 'Hello', body: 'No prompts, see [1].' }))).toEqual([]);
  });

  it('validates WhatsApp and SMS steps and reports steps whose channel cannot send yet', () => {
    expect(validate([newStep('whatsapp', 'w')]).map((i) => i.message)).toEqual(['Choose the template to send.']);
    expect(validate([newStep('sms', 's')]).map((i) => i.message)).toEqual(['Write the message.']);
    const filled = updateConfig([newStep('sms', 's')], 's', { message: 'Hi {{first_name|there}}' });
    expect(validate(filled)).toEqual([]);
    const blocked = validate(filled, { unconnected: { sms: 'SMS is not connected yet.' } });
    expect(blocked).toEqual([{ stepId: 's', message: 'SMS is not connected yet.' }]);
    // Other channels are not affected by another channel's message.
    expect(validate([newStep('wait', 'x')], { unconnected: { sms: 'nope' } })).toEqual([]);
  });

  it('validates a WhatsApp step by its mode: a template with sound variables, or plain text with a message', () => {
    const base = newStep('whatsapp', 'w');
    const msgs = (cfg: Record<string, string>) => validate(updateConfig([base], 'w', cfg)).map((i) => i.message);
    expect(msgs({ templateName: 'start_chat' })).toEqual([]);
    expect(msgs({ templateName: 'start_chat', variables: 'customer_name: {{first_name|there}}' })).toEqual([]);
    expect(msgs({ templateName: 'start_chat', variables: 'oops' })[0]).toMatch(/not a variable/);
    expect(msgs({ mode: 'text' })).toEqual(['Write the message.']);
    expect(msgs({ mode: 'text', message: 'Hello' })).toEqual([]);
    expect(msgs({ mode: 'text', templateName: '' , message: ' ' })).toEqual(['Write the message.']);
  });

  it('treats an older WhatsApp draft that holds only a message as plain text', () => {
    expect(whatsappMode({ message: 'Hi there' })).toBe('text');
    expect(whatsappMode({ message: '' })).toBe('template');
    expect(whatsappMode({})).toBe('template');
    expect(whatsappMode({ mode: 'template', message: 'left over' })).toBe('template');
    expect(whatsappMode({ mode: 'text' })).toBe('text');
    expect(validate(updateConfig([newStep('whatsapp', 'w')], 'w', { mode: '', message: 'Hi' }))).toEqual([]); // an old draft stays valid
  });

  it('summarises a WhatsApp step by its template or its text', () => {
    const custom: never[] = [];
    expect(summarize(updateConfig([newStep('whatsapp', 'w')], 'w', { templateName: 'start_chat' })[0]!, custom)).toBe('Template: start_chat');
    expect(summarize(newStep('whatsapp', 'w'), custom)).toBe('No template yet');
    expect(summarize(updateConfig([newStep('whatsapp', 'w')], 'w', { mode: 'text', message: 'Hello' })[0]!, custom)).toBe('Hello');
  });

  it('finds a step type anywhere in the sequence, including inside branches', () => {
    const tree = addStep([newStep('condition', 'c')], { parentId: 'c', lane: 'no' }, 0, newStep('whatsapp', 'w'));
    expect(hasStepType(tree, 'whatsapp')).toBe(true);
    expect(hasStepType(tree, 'sms')).toBe(false);
    expect(hasStepType([], 'whatsapp')).toBe(false);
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

describe('reordering by drag and drop', () => {
  const ids = (list: { id: string }[]) => list.map((x) => x.id);
  const three = () => [newStep('email', 'a'), newStep('wait', 'w'), newStep('email', 'b')];

  it('moves a step above or below others in the main lane', () => {
    expect(ids(reorderStep(three(), main, 2, 0))).toEqual(['b', 'a', 'w']); // dragged to the top
    expect(ids(reorderStep(three(), main, 0, 2))).toEqual(['w', 'b', 'a']); // dragged to the bottom
    expect(ids(reorderStep(three(), main, 1, 2))).toEqual(['a', 'b', 'w']);
  });

  it('leaves the list alone for a drop in place or an index that does not exist, and never mutates its input', () => {
    const base = three();
    expect(reorderStep(base, main, 1, 1)).toBe(base);
    expect(reorderStep(base, main, -1, 1)).toBe(base);
    expect(reorderStep(base, main, 0, 7)).toBe(base);
    reorderStep(base, main, 2, 0);
    expect(ids(base)).toEqual(['a', 'w', 'b']);
  });

  it('reorders inside an if/else branch without touching the main lane or the other branch', () => {
    const yes = { parentId: 'c', lane: 'yes' } as const;
    let s = [newStep('condition', 'c'), newStep('email', 'after')];
    s = addStep(s, yes, 0, newStep('tag', 't1'));
    s = addStep(s, yes, 1, newStep('tag', 't2'));
    s = addStep(s, { parentId: 'c', lane: 'no' }, 0, newStep('stop', 'x'));
    const out = reorderStep(s, yes, 0, 1);
    expect(ids(out[0]?.yes ?? [])).toEqual(['t2', 't1']);
    expect(ids(out[0]?.no ?? [])).toEqual(['x']);
    expect(ids(out)).toEqual(['c', 'after']);
  });

  it('carries a branching step\'s branches along when it is dragged', () => {
    let s = [newStep('email', 'a'), newStep('condition', 'c')];
    s = addStep(s, { parentId: 'c', lane: 'yes' }, 0, newStep('tag', 't'));
    const out = reorderStep(s, main, 1, 0);
    expect(ids(out)).toEqual(['c', 'a']);
    expect(ids(out[0]?.yes ?? [])).toEqual(['t']);
  });

  it('shows a "no wait" prompt where a drag leaves two messages back to back', () => {
    const moved = reorderStep(three(), main, 1, 2); // email, email, wait
    expect(sendsRightAfter(moved, 1)).toBe(true);
  });
});

describe('filter step', () => {
  it('starts with one empty condition, which is reported until it is filled in', () => {
    const step = newStep('filter', 'f');
    expect(step.filter?.children).toHaveLength(1);
    expect(validate([step]).map((i) => i.message)).toEqual(['Fill in at least one condition for leads to match.']);
    expect(summarize(step)).toBe('No conditions yet');
  });

  it('is valid, and described in words, once a condition has a value', () => {
    const base = newStep('filter', 'f');
    const filled = updateFilter([base], 'f', { ...base.filter!, children: [{ ...newRule('country'), operator: 'equals', value: 'India' }] });
    expect(validate(filled)).toEqual([]);
    expect(summarize(filled[0]!)).toBe('Only if Country is India');
  });

  it('can be edited inside an if/else branch', () => {
    const f = newStep('filter', 'f');
    const tree = addStep([newStep('condition', 'c')], { parentId: 'c', lane: 'no' }, 0, f);
    const out = updateFilter(tree, 'f', { ...f.filter!, children: [{ ...newRule('company'), value: 'Acme' }] });
    expect(validate(out).filter((i) => i.stepId === 'f')).toEqual([]);
    expect(validate(tree).filter((i) => i.stepId === 'f')).toHaveLength(1);
  });

  it('is not given an automatic wait: it is a check, not a message', () => {
    const s = addStep([newStep('email', 'a')], main, 1, newStep('filter', 'f'), { waitId: 'w' });
    expect(s.map((x) => x.type)).toEqual(['email', 'filter']);
  });
});
