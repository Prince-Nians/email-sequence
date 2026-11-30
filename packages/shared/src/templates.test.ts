import { describe, expect, it } from 'vitest';
import { bracketPlaceholders, describeRenderProblems, leadVariable, renderTemplate, SAMPLE_LEAD, templateProblems } from './templates';

describe('rendering', () => {
  it('fills variables from the lead and ignores spacing and case inside the braces', () => {
    const r = renderTemplate('Hi {{first_name}}, {{ Company }} and {{ full_name }}', SAMPLE_LEAD);
    expect(r).toEqual({ text: 'Hi Alex, Acme Co and Alex Sample', missing: [], unknown: [] });
  });

  it('uses the fallback only when the lead has no value, and allows an empty fallback', () => {
    expect(renderTemplate('Hi {{first_name|there}}', { firstName: 'Sam' }).text).toBe('Hi Sam');
    expect(renderTemplate('Hi {{first_name|there}}', {}).text).toBe('Hi there');
    expect(renderTemplate('Hi {{first_name|there}}', { firstName: '   ' }).text).toBe('Hi there');
    expect(renderTemplate('Hello{{company| at your company}}.', {}).text).toBe('Hello at your company.');
    expect(renderTemplate('Hello{{company|}}.', {})).toEqual({ text: 'Hello.', missing: [], unknown: [] });
  });

  it('reports a variable that has no value and no fallback, instead of sending "Hi ,"', () => {
    const r = renderTemplate('Hi {{first_name}}, {{company}}', { company: 'Acme' });
    expect(r.missing).toEqual(['first_name']);
    expect(r.text).toBe('Hi , Acme');
    expect(describeRenderProblems(r)).toMatch(/\{\{first_name\}\} has no value for this lead and no fallback, like \{\{first_name\|there\}\}/);
  });

  it('reports unknown variables, and supports custom fields', () => {
    const r = renderTemplate('{{nickname|x}} {{custom.plan}} {{custom.seats|many}}', { custom: { plan: 'Pro' } });
    expect(r.unknown).toEqual(['nickname']);
    expect(r.text).toBe(' Pro many');
    expect(describeRenderProblems(r)).toMatch(/\{\{nickname\}\} is not a variable/);
    expect(describeRenderProblems(renderTemplate('fine', {}))).toBeNull();
  });

  it('does not let a value or fallback carry line breaks into a subject line', () => {
    const r = renderTemplate('Hi {{first_name}}', { firstName: 'Sam\r\nBcc: x@y.z' });
    expect(r.text).not.toMatch(/[\r\n]/);
    expect(renderTemplate('{{x|a\nb}}', {}).unknown).toEqual(['x']);
    expect(renderTemplate('{{company|a\nb}}', {}).text).toBe('a b');
  });

  it('leaves text without placeholders alone, including single braces', () => {
    expect(renderTemplate('Plain {text} and {{ }} stay', {}).text).toBe('Plain {text} and {{ }} stay');
  });

  it('builds a full name from whatever parts exist', () => {
    expect(leadVariable({ firstName: 'Sam' }, 'full_name')).toBe('Sam');
    expect(leadVariable({ lastName: 'Lee' }, 'full_name')).toBe('Lee');
    expect(leadVariable({}, 'full_name')).toBe('');
    expect(leadVariable({ custom: { n: 5 } }, 'custom.n')).toBe('5');
  });
});

describe('template problems (what the editor warns about)', () => {
  it('lists variables without a fallback and unknown variables once each', () => {
    expect(templateProblems('{{first_name}} {{first_name}} {{company|x}} {{ghost}} {{ghost|y}}')).toEqual({ missingFallback: ['first_name'], unknown: ['ghost'] });
    expect(templateProblems('no placeholders')).toEqual({ missingFallback: [], unknown: [] });
    expect(templateProblems('{{custom.plan}}')).toEqual({ missingFallback: ['custom.plan'], unknown: [] });
  });
});

describe('bracketed prompts', () => {
  it('finds [prompts to the author] once each, and ignores single characters and long passages', () => {
    expect(bracketPlaceholders('Hi, [your name] and [the event] and [your name] again')).toEqual(['[your name]', '[the event]']);
    expect(bracketPlaceholders('See [1] and [a]')).toEqual([]);
    expect(bracketPlaceholders(`[${'x'.repeat(61)}]`)).toEqual([]);
    expect(bracketPlaceholders('No prompts, just {{first_name|there}}')).toEqual([]);
    expect(bracketPlaceholders('[multi\nline]')).toEqual([]);
  });
});
