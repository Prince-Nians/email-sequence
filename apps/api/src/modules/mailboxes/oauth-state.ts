import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isOAuthProvider, OAUTH_RESULT_STATUSES, type OAuthProvider, type OAuthResult } from '@niansmail/shared';

/** How long a person has to finish signing in at Google or Microsoft. */
export const STATE_TTL_MS = 10 * 60_000;

/** What the `state` value carries. It is signed, so the provider and the browser can hold it but not change it. */
export interface OAuthState { u: string; w: string; p: OAuthProvider; n: string; e: number }

const b64url = (b: Buffer) => b.toString('base64url');
const key = (secret: string, purpose: string) => createHmac('sha256', secret).update(purpose).digest();

export function newNonce(): string { return b64url(randomBytes(24)); }

/** `payload.signature`, both base64url. The signing key is derived from the session secret for this one purpose. */
export function signState(secret: string, s: OAuthState): string {
  const payload = b64url(Buffer.from(JSON.stringify(s), 'utf8'));
  const sig = b64url(createHmac('sha256', key(secret, 'oauth-state-v1')).update(payload).digest());
  return `${payload}.${sig}`;
}

/** The state, or null when it is malformed, not signed by this server, or older than ten minutes. */
export function verifyState(secret: string, token: unknown, now: number = Date.now()): OAuthState | null {
  if (typeof token !== 'string' || token.length > 2048) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts as [string, string];
  const expected = createHmac('sha256', key(secret, 'oauth-state-v1')).update(payload).digest();
  let given: Buffer;
  try { given = Buffer.from(sig, 'base64url'); } catch { return null; }
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const s = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Partial<OAuthState>;
    if (typeof s.u !== 'string' || typeof s.w !== 'string' || typeof s.n !== 'string' || typeof s.e !== 'number' || typeof s.p !== 'string' || !isOAuthProvider(s.p)) return null;
    if (s.e < now || s.e > now + STATE_TTL_MS + 60_000) return null;
    return { u: s.u, w: s.w, p: s.p, n: s.n, e: s.e };
  } catch { return null; }
}

/**
 * PKCE: the code the provider returns is useless without the verifier, so a code intercepted in the redirect cannot be
 * redeemed. The verifier is derived from the state's nonce and the server's secret, so nothing has to be stored between the
 * two requests, and nobody who sees the nonce (the browser, the provider) can work it out.
 */
export function pkceVerifier(secret: string, nonce: string): string {
  return b64url(createHmac('sha256', key(secret, 'oauth-pkce-v1')).update(nonce).digest());
}
export function pkceChallenge(verifier: string): string { return b64url(createHash('sha256').update(verifier).digest()); }

export interface IdClaims { email?: string; emailVerified?: boolean; name?: string }

/**
 * Reads the address (and name) from the ID token the provider returned. The token arrived straight from the provider's token
 * address over TLS in answer to our own request, so its contents are taken as given and its signature is not checked
 * (OpenID Connect Core 3.1.3.7). The connection check then proves the address by logging in to the real mail servers with
 * the access token, so a claim that names someone else's address fails there.
 */
export function readIdToken(idToken: unknown): IdClaims | null {
  if (typeof idToken !== 'string' || idToken.length > 16_384) return null;
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  try {
    const c = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as Record<string, unknown>;
    if (typeof c !== 'object' || c === null || Array.isArray(c)) return null;
    const pick = (v: unknown) => (typeof v === 'string' && v.includes('@') ? v : undefined);
    const verified = c.email_verified;
    return {
      email: pick(c.email) ?? pick(c.preferred_username),
      emailVerified: verified === undefined ? undefined : verified === true || verified === 'true',
      name: typeof c.name === 'string' ? c.name : undefined,
    };
  } catch { return null; }
}

// ---- the result handed to the sign-in window ----

/** How long the sign-in window has to read its result. */
export const RESULT_TTL_MS = 5 * 60_000;

/**
 * The sign-in window is sent to a web page with the outcome. The address must not carry the wording itself, or anyone could
 * send a person a link whose text says whatever they like on our own domain. So the address carries this signed value
 * instead, bound to the person who finished the sign-in, and the page asks the server to read it back. A value made for
 * someone else, made by someone else, or older than five minutes reads as nothing.
 */
export function signResult(secret: string, userId: string, result: OAuthResult, now: number = Date.now()): string {
  const payload = b64url(Buffer.from(JSON.stringify({ u: userId, r: result, e: now + RESULT_TTL_MS }), 'utf8'));
  return `${payload}.${b64url(createHmac('sha256', key(secret, 'oauth-result-v1')).update(payload).digest())}`;
}

export function verifyResult(secret: string, token: unknown, userId: string, now: number = Date.now()): OAuthResult | null {
  if (typeof token !== 'string' || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts as [string, string];
  const expected = createHmac('sha256', key(secret, 'oauth-result-v1')).update(payload).digest();
  let given: Buffer;
  try { given = Buffer.from(sig, 'base64url'); } catch { return null; }
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { u?: unknown; r?: Partial<OAuthResult>; e?: unknown };
    if (p.u !== userId || typeof p.e !== 'number' || p.e < now || p.e > now + RESULT_TTL_MS + 60_000) return null;
    const r = p.r;
    if (typeof r !== 'object' || r === null || !(OAUTH_RESULT_STATUSES as readonly unknown[]).includes(r.status)) return null;
    const str = (v: unknown, max: number) => (typeof v === 'string' && v.length <= max ? v : undefined);
    const provider = typeof r.provider === 'string' && isOAuthProvider(r.provider) ? r.provider : undefined;
    return {
      status: r.status!,
      ...(provider ? { provider } : {}),
      ...(str(r.mailbox, 64) ? { mailbox: str(r.mailbox, 64) } : {}),
      ...(str(r.email, 254) ? { email: str(r.email, 254) } : {}),
      ...(str(r.message, 500) ? { message: str(r.message, 500) } : {}),
    };
  } catch { return null; }
}
