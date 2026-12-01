import { describe, expect, it } from 'vitest';
import { newNonce, pkceChallenge, pkceVerifier, readIdToken, RESULT_TTL_MS, signResult, signState, STATE_TTL_MS, verifyResult, verifyState, type OAuthState } from './oauth-state';

const SECRET = 'a-session-secret-of-some-length-0123';
const now = 1_800_000_000_000;
const state = (over: Partial<OAuthState> = {}): OAuthState => ({ u: 'user-1', w: 'ws-1', p: 'google', n: newNonce(), e: now + STATE_TTL_MS, ...over });
const jwt = (claims: object) => `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;

describe('signed state', () => {
  it('round-trips, and carries who started the sign-in, for which workspace and provider', () => {
    const s = state();
    expect(verifyState(SECRET, signState(SECRET, s), now)).toEqual(s);
  });

  it('rejects a value signed with another secret, edited, truncated, or not ours at all', () => {
    const token = signState(SECRET, state());
    expect(verifyState('another-secret-of-some-length-9876', token, now)).toBeNull();
    const [payload, sig] = token.split('.') as [string, string];
    const edited = Buffer.from(JSON.stringify({ ...state(), u: 'someone-else' })).toString('base64url');
    expect(verifyState(SECRET, `${edited}.${sig}`, now)).toBeNull();
    expect(verifyState(SECRET, `${payload}.${sig.slice(0, -2)}`, now)).toBeNull();
    expect(verifyState(SECRET, payload, now)).toBeNull();
    expect(verifyState(SECRET, '', now)).toBeNull();
    expect(verifyState(SECRET, undefined, now)).toBeNull();
    expect(verifyState(SECRET, 'x'.repeat(5000), now)).toBeNull();
    expect(verifyState(SECRET, { not: 'a string' }, now)).toBeNull();
  });

  it('rejects an expired state, and one that claims to live longer than it should', () => {
    expect(verifyState(SECRET, signState(SECRET, state({ e: now - 1 })), now)).toBeNull();
    expect(verifyState(SECRET, signState(SECRET, state({ e: now + 24 * 3_600_000 })), now)).toBeNull();
  });

  it('rejects a signed value with an unknown provider or wrong field types', () => {
    expect(verifyState(SECRET, signState(SECRET, state({ p: 'yahoo' as never })), now)).toBeNull();
    expect(verifyState(SECRET, signState(SECRET, state({ u: 5 as never })), now)).toBeNull();
  });
});

describe('PKCE', () => {
  it('derives the same verifier from the same nonce and secret, and a different one otherwise', () => {
    const n = newNonce();
    expect(pkceVerifier(SECRET, n)).toBe(pkceVerifier(SECRET, n));
    expect(pkceVerifier(SECRET, n)).not.toBe(pkceVerifier(SECRET, newNonce()));
    expect(pkceVerifier('another-secret-of-some-length-9876', n)).not.toBe(pkceVerifier(SECRET, n));
  });
  it('makes the S256 challenge from RFC 7636 appendix B', () => {
    expect(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
});

describe('reading the ID token', () => {
  it('reads the address, whether it is verified, and the name', () => {
    expect(readIdToken(jwt({ email: 'alex@gmail.com', email_verified: true, name: 'Alex' }))).toEqual({ email: 'alex@gmail.com', emailVerified: true, name: 'Alex' });
  });
  it('falls back to preferred_username when there is no email claim, as Microsoft accounts often have', () => {
    expect(readIdToken(jwt({ preferred_username: 'sam@contoso.com' }))?.email).toBe('sam@contoso.com');
    expect(readIdToken(jwt({ preferred_username: 'not-an-address' }))?.email).toBeUndefined();
  });
  it('treats "false" and the string "false" as not verified, and an absent claim as unknown', () => {
    expect(readIdToken(jwt({ email: 'a@b.co', email_verified: false }))?.emailVerified).toBe(false);
    expect(readIdToken(jwt({ email: 'a@b.co', email_verified: 'false' }))?.emailVerified).toBe(false);
    expect(readIdToken(jwt({ email: 'a@b.co', email_verified: 'true' }))?.emailVerified).toBe(true);
    expect(readIdToken(jwt({ email: 'a@b.co' }))?.emailVerified).toBeUndefined();
  });
  it('returns null for anything that is not a token', () => {
    for (const bad of [undefined, null, 5, '', 'a.b', 'a.b.c.d', 'a.!!!.c', `a.${Buffer.from('[1]').toString('base64url')}.c`, 'x'.repeat(20_000)]) expect(readIdToken(bad)).toBeNull();
  });
});

describe('the result handed to the sign-in window', () => {
  const result = { status: 'connected' as const, provider: 'google' as const, mailbox: '5f2f6c0e-3b6a-4b0e-9a55-1f0f4e6b9d11', email: 'alex@gmail.test', message: 'Signed in again.' };

  it('reads back for the person it was made for, and for nobody else', () => {
    const token = signResult(SECRET, 'user-1', result, now);
    expect(verifyResult(SECRET, token, 'user-1', now)).toEqual(result);
    expect(verifyResult(SECRET, token, 'user-2', now)).toBeNull();
  });

  it('runs out after five minutes', () => {
    const token = signResult(SECRET, 'user-1', result, now);
    expect(verifyResult(SECRET, token, 'user-1', now + RESULT_TTL_MS - 1)).not.toBeNull();
    expect(verifyResult(SECRET, token, 'user-1', now + RESULT_TTL_MS + 1)).toBeNull();
  });

  it('rejects another key, an edited payload, and anything that is not a value of ours', () => {
    const token = signResult(SECRET, 'user-1', result, now);
    expect(verifyResult('another-secret-of-some-length-9876', token, 'user-1', now)).toBeNull();
    const [payload, sig] = token.split('.') as [string, string];
    const edited = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString()), r: { status: 'failed', message: 'Call us' } })).toString('base64url');
    expect(verifyResult(SECRET, `${edited}.${sig}`, 'user-1', now)).toBeNull();
    for (const bad of [undefined, null, 5, '', 'a', 'a.b.c', 'x'.repeat(5000), {}]) expect(verifyResult(SECRET, bad, 'user-1', now)).toBeNull();
  });

  it('is not interchangeable with the sign-in state, which is signed for a different purpose', () => {
    const signedState = signState(SECRET, { u: 'user-1', w: 'ws-1', p: 'google', n: newNonce(), e: now + STATE_TTL_MS });
    expect(verifyResult(SECRET, signedState, 'user-1', now)).toBeNull();
    expect(verifyState(SECRET, signResult(SECRET, 'user-1', result, now), now)).toBeNull();
  });

  it('drops fields of the wrong type or length instead of passing them on', () => {
    const odd = signResult(SECRET, 'user-1', { status: 'failed', provider: 'yahoo' as never, mailbox: 5 as never, email: 'a'.repeat(300), message: 'x'.repeat(600) }, now);
    expect(verifyResult(SECRET, odd, 'user-1', now)).toEqual({ status: 'failed' });
  });
});
