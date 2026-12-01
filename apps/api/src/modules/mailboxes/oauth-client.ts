import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { OAUTH_PROVIDERS, type OAuthAvailability, type OAuthProvider } from '@niansmail/shared';
import { loadConfig, primaryWebOrigin } from '../../common/config';
import { OAUTH_DEFS, type MailTarget } from './oauth-providers';

/** Where the deployment's Google and Microsoft credentials live, and how the sign-in is reached. A class so tests can change it. */
export class OAuthSettings {
  private readonly cfg = loadConfig();
  clients: Partial<Record<OAuthProvider, { id: string; secret: string }>> = {
    ...(this.cfg.GOOGLE_CLIENT_ID && this.cfg.GOOGLE_CLIENT_SECRET ? { google: { id: this.cfg.GOOGLE_CLIENT_ID, secret: this.cfg.GOOGLE_CLIENT_SECRET } } : {}),
    ...(this.cfg.MICROSOFT_CLIENT_ID && this.cfg.MICROSOFT_CLIENT_SECRET ? { microsoft: { id: this.cfg.MICROSOFT_CLIENT_ID, secret: this.cfg.MICROSOFT_CLIENT_SECRET } } : {}),
  };
  tenant = this.cfg.MICROSOFT_TENANT;
  /** Development and tests only. When set, sign-in and the mail servers are the fake ones on this machine. */
  devBase: string | undefined = this.cfg.OAUTH_DEV_BASE;
  devMail: { smtp: MailTarget; imap: MailTarget } = { smtp: { host: '127.0.0.1', port: 2587, security: 'starttls' }, imap: { host: '127.0.0.1', port: 2993, security: 'ssl' } };
  /** The address people reach the web app at. The sign-in comes back to `/api/v1/oauth/<provider>/callback` on it. */
  webOrigin = primaryWebOrigin(this.cfg);
  timeoutMs = 10_000;
}

/** A failed call to the provider, in words that are safe to log: never a token, never the provider's free text. */
export class OAuthError extends Error {
  constructor(readonly kind: 'invalid_grant' | 'unreachable' | 'rejected' | 'bad_response' | 'no_refresh_token', message: string) { super(message); }
}

const tokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.coerce.number().int().positive().max(86_400).default(3600),
  id_token: z.string().optional(),
  scope: z.string().optional(),
  token_type: z.string().optional(),
});
export interface Tokens { accessToken: string; refreshToken?: string; expiresInSec: number; idToken?: string; scope?: string }

const MAX_RESPONSE = 64 * 1024;
const SKEW_MS = 60_000;
const CACHE_MAX = 2000;

/**
 * Everything that talks to Google or Microsoft: building the sign-in address, trading the code for tokens, and refreshing an
 * access token. The addresses it calls are fixed in code (or the development fake), never taken from a request. It sends the
 * client secret only in the body of a request to the provider's token address, and it never logs a request or response body.
 */
@Injectable()
export class OAuthClient {
  readonly settings = new OAuthSettings();
  private readonly log = new Logger('OAuth');
  /** Access tokens live in memory only, keyed by mailbox, until a minute before they expire. */
  private readonly cache = new Map<string, { token: string; expiresAt: number }>();

  availability(): OAuthAvailability {
    return Object.fromEntries(OAUTH_PROVIDERS.map((p) => [p, Boolean(this.settings.clients[p])])) as OAuthAvailability;
  }

  isConfigured(p: OAuthProvider): boolean { return Boolean(this.settings.clients[p]); }

  redirectUri(p: OAuthProvider): string { return `${this.settings.webOrigin}/api/v1/oauth/${p}/callback`; }

  private endpoints(p: OAuthProvider) {
    return this.settings.devBase
      ? { authorize: `${this.settings.devBase}/${p}/authorize`, token: `${this.settings.devBase}/${p}/token` }
      : OAUTH_DEFS[p].endpoints(this.settings.tenant);
  }

  /** The SMTP and IMAP servers a signed-in mailbox uses. */
  mailTargets(p: OAuthProvider): { smtp: MailTarget; imap: MailTarget } {
    return this.settings.devBase ? this.settings.devMail : { smtp: OAUTH_DEFS[p].smtp, imap: OAUTH_DEFS[p].imap };
  }

  authorizeUrl(p: OAuthProvider, state: string, codeChallenge: string): string {
    const client = this.settings.clients[p];
    if (!client) throw new OAuthError('rejected', 'not configured');
    const q = new URLSearchParams({
      client_id: client.id, redirect_uri: this.redirectUri(p), response_type: 'code', scope: OAUTH_DEFS[p].scopes.join(' '),
      state, code_challenge: codeChallenge, code_challenge_method: 'S256', ...OAUTH_DEFS[p].authParams,
    });
    return `${this.endpoints(p).authorize}?${q.toString()}`;
  }

  private async post(p: OAuthProvider, form: Record<string, string>): Promise<unknown> {
    const client = this.settings.clients[p];
    if (!client) throw new OAuthError('rejected', 'not configured');
    let res: Response;
    try {
      res = await fetch(this.endpoints(p).token, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(this.settings.timeoutMs),
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: new URLSearchParams({ ...form, client_id: client.id, client_secret: client.secret }),
      });
    } catch {
      throw new OAuthError('unreachable', `${p} did not answer`);
    }
    const text = await res.text();
    if (text.length > MAX_RESPONSE) throw new OAuthError('bad_response', `${p} sent an oversized answer`);
    let body: unknown;
    try { body = JSON.parse(text); } catch { body = undefined; }
    if (!res.ok) {
      // Only the short error code is read, and only to tell a refused sign-in from a failure. The description is provider text.
      const code = typeof (body as { error?: unknown } | undefined)?.error === 'string' ? (body as { error: string }).error : '';
      this.log.warn({ event: 'oauth.token_refused', provider: p, status: res.status, error: code.slice(0, 40) });
      throw new OAuthError(code === 'invalid_grant' ? 'invalid_grant' : 'rejected', `${p} refused the request`);
    }
    return body;
  }

  private parse(p: OAuthProvider, body: unknown): Tokens {
    const t = tokenSchema.safeParse(body);
    if (!t.success || (t.data.token_type && t.data.token_type.toLowerCase() !== 'bearer')) throw new OAuthError('bad_response', `${p} sent an answer we could not read`);
    return { accessToken: t.data.access_token, refreshToken: t.data.refresh_token, expiresInSec: t.data.expires_in, idToken: t.data.id_token, scope: t.data.scope };
  }

  /** Trades the one-time code from the redirect for tokens. `verifier` is the PKCE verifier that matches the challenge sent earlier. */
  async exchangeCode(p: OAuthProvider, code: string, verifier: string): Promise<Tokens> {
    return this.parse(p, await this.post(p, { grant_type: 'authorization_code', code, redirect_uri: this.redirectUri(p), code_verifier: verifier }));
  }

  /** A new access token from the stored refresh token. Microsoft also returns a new refresh token, which the caller must keep. */
  async refresh(p: OAuthProvider, refreshToken: string): Promise<Tokens> {
    return this.parse(p, await this.post(p, { grant_type: 'refresh_token', refresh_token: refreshToken }));
  }

  // ---- access tokens kept for a mailbox ----

  cached(mailboxId: string, now = Date.now()): string | undefined {
    const hit = this.cache.get(mailboxId);
    if (!hit) return undefined;
    if (hit.expiresAt - SKEW_MS <= now) { this.cache.delete(mailboxId); return undefined; }
    return hit.token;
  }

  remember(mailboxId: string, token: string, expiresInSec: number, now = Date.now()): void {
    if (this.cache.size >= CACHE_MAX) this.cache.delete(this.cache.keys().next().value as string);
    this.cache.set(mailboxId, { token, expiresAt: now + expiresInSec * 1000 });
  }

  forget(mailboxId: string): void { this.cache.delete(mailboxId); }
}
