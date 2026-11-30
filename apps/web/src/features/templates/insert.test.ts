import { templateProblems } from '@niansmail/shared';
import { describe, expect, it } from 'vitest';
import { insertText, VARIABLE_CHIPS } from './insert';

describe('inserting a variable', () => {
  it('goes at the cursor, replaces a selection, and reports where the cursor lands', () => {
    expect(insertText('Hi ,', 3, 3, '{{first_name|there}}')).toEqual({ value: 'Hi {{first_name|there}},', cursor: 23 });
    expect(insertText('Hi NAME,', 3, 7, 'X')).toEqual({ value: 'Hi X,', cursor: 4 });
    expect(insertText('abc', 0, 0, 'Z')).toEqual({ value: 'Zabc', cursor: 1 });
    expect(insertText('abc', 3, 3, 'Z')).toEqual({ value: 'abcZ', cursor: 4 });
  });

  it('copes with a cursor outside the text or a backwards selection', () => {
    expect(insertText('abc', 99, 99, 'Z').value).toBe('abcZ');
    expect(insertText('abc', -5, -5, 'Z').value).toBe('Zabc');
    expect(insertText('abc', 2, 1, 'Z').value).toBe('abZc');
  });
});

describe('variable chips', () => {
  it('only insert variables that exist and always carry a fallback', () => {
    for (const c of VARIABLE_CHIPS) expect(templateProblems(c.text), c.label).toEqual({ missingFallback: [], unknown: [] });
  });
});
