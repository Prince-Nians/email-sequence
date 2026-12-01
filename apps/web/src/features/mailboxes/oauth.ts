import { isOAuthProvider, OAUTH_RESULT_STATUSES, type OAuthResult, type OAuthResultStatus } from '@niansmail/shared';

/** How the sign-in window tells the page that opened it. A broadcast channel works even when the browser has cut the two windows apart. */
export const OAUTH_CHANNEL = 'niansmail-oauth';
export interface OAuthMessage { type: 'oauth-result'; result: OAuthResult }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTROL = /[\u0000-\u001f\u007f]/g;
const isStatus = (s: unknown): s is OAuthResultStatus => (OAUTH_RESULT_STATUSES as readonly unknown[]).includes(s);

/** The only wording the address of the finished-sign-in page may ask for. It names a reason, never carries text. */
export const OAUTH_FIXED_REASONS = { session: 'Your NiansMail session has ended. Log in again, then start again from the mailbox screen.' } as const;
export type OAuthFixedReason = keyof typeof OAUTH_FIXED_REASONS;
export const isFixedReason = (v: unknown): v is OAuthFixedReason => typeof v === 'string' && Object.prototype.hasOwnProperty.call(OAUTH_FIXED_REASONS, v);

/**
 * Checks a result the server returned for this person, before it is shown or passed on. The server already verified it; this
 * keeps the page safe whatever arrives. Anything unexpected is dropped, and a value with no valid status is rejected.
 */
export function normaliseOAuthResult(data: unknown): OAuthResult | null {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const d = data as Record<string, unknown>;
  if (!isStatus(d.status)) return null;
  const text = (v: unknown, max: number) => (typeof v === 'string' && v.length <= max ? v : undefined);
  const provider = typeof d.provider === 'string' && isOAuthProvider(d.provider) ? d.provider : undefined;
  const mailbox = typeof d.mailbox === 'string' && UUID.test(d.mailbox) ? d.mailbox : undefined;
  const email = text(d.email, 254)?.includes('@') ? text(d.email, 254) : undefined;
  const message = text(d.message, 500)?.replace(CONTROL, ' ');
  return { status: d.status, ...(provider ? { provider } : {}), ...(mailbox ? { mailbox } : {}), ...(email ? { email } : {}), ...(message ? { message } : {}) };
}

/** A message from the channel, checked before it is believed: it must name a status, and a connected result must carry the mailbox. */
export function isOAuthMessage(data: unknown): data is OAuthMessage {
  if (typeof data !== 'object' || data === null) return false;
  const m = data as { type?: unknown; result?: { status?: unknown; mailbox?: unknown } };
  if (m.type !== 'oauth-result' || typeof m.result !== 'object' || m.result === null || !isStatus(m.result.status)) return false;
  return m.result.status !== 'connected' || (typeof m.result.mailbox === 'string' && UUID.test(m.result.mailbox));
}

/** One line for the person, for a result that did not connect anything. */
export function describeNotConnected(r: OAuthResult): string {
  return r.message ?? (r.status === 'denied' ? 'You chose not to allow access, so nothing was connected.' : 'The sign-in did not finish. Try again.');
}
