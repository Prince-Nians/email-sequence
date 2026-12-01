import { describe, expect, it } from 'vitest';
import { describeNotConnected, isFixedReason, isOAuthMessage, normaliseOAuthResult, OAUTH_FIXED_REASONS } from './oauth';

const ID = '5f2f6c0e-3b6a-4b0e-9a55-1f0f4e6b9d11';

describe('normaliseOAuthResult', () => {
  it('keeps a well-formed result', () => {
    expect(normaliseOAuthResult({ status: 'connected', provider: 'google', mailbox: ID, email: 'alex@gmail.test' })).toEqual({ status: 'connected', provider: 'google', mailbox: ID, email: 'alex@gmail.test' });
    expect(normaliseOAuthResult({ status: 'failed', provider: 'microsoft', message: 'Try again' })).toEqual({ status: 'failed', provider: 'microsoft', message: 'Try again' });
    expect(normaliseOAuthResult({ status: 'denied' })?.status).toBe('denied');
  });

  it('rejects anything without a real status, and anything that is not an object', () => {
    for (const bad of [null, undefined, 'x', 5, [], [{ status: 'failed' }], {}, { status: 'hacked' }]) expect(normaliseOAuthResult(bad)).toBeNull();
  });

  it('drops values that are not what they should be', () => {
    expect(normaliseOAuthResult({ status: 'connected', provider: 'yahoo', mailbox: 'not-an-id', email: 'nope' })).toEqual({ status: 'connected' });
    expect(normaliseOAuthResult({ status: 'failed', message: 5, email: 7 })).toEqual({ status: 'failed' });
  });

  it('strips control characters from the message and refuses one that is too long', () => {
    expect(normaliseOAuthResult({ status: 'failed', message: 'a\u0000b\nc' })?.message).toBe('a b c');
    expect(normaliseOAuthResult({ status: 'failed', message: 'x'.repeat(900) })).toEqual({ status: 'failed' });
  });
});

describe('the fixed reasons the address may ask for', () => {
  it('knows only the reasons it has wording for, and never treats a lookalike as one', () => {
    expect(isFixedReason('session')).toBe(true);
    for (const bad of ['toString', '__proto__', 'constructor', 'hasOwnProperty', '', null, undefined, 5, 'Session']) expect(isFixedReason(bad)).toBe(false);
    expect(OAUTH_FIXED_REASONS.session).toMatch(/session has ended/);
  });
});

describe('isOAuthMessage', () => {
  it('accepts a result message, and requires a real mailbox id on a connected one', () => {
    expect(isOAuthMessage({ type: 'oauth-result', result: { status: 'failed' } })).toBe(true);
    expect(isOAuthMessage({ type: 'oauth-result', result: { status: 'denied' } })).toBe(true);
    expect(isOAuthMessage({ type: 'oauth-result', result: { status: 'connected', mailbox: ID } })).toBe(true);
    expect(isOAuthMessage({ type: 'oauth-result', result: { status: 'connected' } })).toBe(false);
    expect(isOAuthMessage({ type: 'oauth-result', result: { status: 'connected', mailbox: '../../x' } })).toBe(false);
  });
  it('rejects anything else', () => {
    for (const bad of [null, undefined, 'x', 5, {}, { type: 'other', result: { status: 'failed' } }, { type: 'oauth-result' }, { type: 'oauth-result', result: { status: 'sure' } }]) expect(isOAuthMessage(bad)).toBe(false);
  });
});

describe('describeNotConnected', () => {
  it('uses the message when there is one, and a sensible line when there is not', () => {
    expect(describeNotConnected({ status: 'failed', message: 'Google did not accept it.' })).toBe('Google did not accept it.');
    expect(describeNotConnected({ status: 'denied' })).toMatch(/chose not to allow/);
    expect(describeNotConnected({ status: 'failed' })).toMatch(/did not finish/);
  });
});
