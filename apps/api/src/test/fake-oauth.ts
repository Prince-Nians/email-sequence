import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A stand-in for Google's and Microsoft's sign-in, for tests and for trying "Continue with Google" on your own machine with
 * no real account involved. It speaks just enough of OAuth 2.0 (authorization code with PKCE, refresh tokens) and issues
 * made-up tokens. Bound to loopback only. Nothing here is a credential for anything real.
 *
 * It is a model of the providers, not the providers: it proves our side of the exchange, not each provider's quirks.
 */
export interface FakeAccount {
  name?: string;
  /** The ID token says this address is not verified. */
  unverified?: boolean;
  /** The sign-in answers without a refresh token. */
  noRefreshToken?: boolean;
  /** The consent screen is answered with the mail permission left unticked. */
  withoutMailScope?: boolean;
}
export interface FakeOAuthOptions { clientId: string; clientSecret: string; accounts: Record<string, FakeAccount>; port?: number; accessTokenSeconds?: number; /** Microsoft-style: every refresh returns a new refresh token. */ rotateRefreshTokens?: boolean }
export interface FakeOAuth {
  url: string;
  /** What each request to the token address asked for, in order, without any secret. */
  tokenRequests: { provider: string; grant: string }[];
  /** Makes a one-time code as if the person had signed in and agreed. Returns it for use at the callback. */
  issueCode(args: { provider: string; email: string; redirectUri: string; challenge: string; scope?: string }): string;
  isValidAccessToken(email: string, token: string): boolean;
  revokeRefreshTokens(email: string): void;
  expireAccessTokens(): void;
  accessTokenSeconds: number;
  rotateRefreshTokens: boolean;
  close(): Promise<void>;
}

const MAIL_SCOPE: Record<string, string> = { google: 'https://mail.google.com/', microsoft: 'https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send' };
const rand = () => randomBytes(24).toString('base64url');
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export async function startFakeOAuth(opts: FakeOAuthOptions): Promise<FakeOAuth> {
  interface Code { provider: string; email: string; redirectUri: string; challenge: string; scope: string; used: boolean }
  const codes = new Map<string, Code>();
  const access = new Map<string, { email: string; expires: number }>();
  const refresh = new Map<string, { email: string; provider: string; valid: boolean }>();
  const tokenRequests: { provider: string; grant: string }[] = [];
  const self = { accessTokenSeconds: opts.accessTokenSeconds ?? 3600, rotate: opts.rotateRefreshTokens ?? false };

  const mint = (c: Omit<Code, 'used'>) => { const code = rand(); codes.set(code, { ...c, used: false }); return code; };
  const issue = (provider: string, email: string, scope: string, includeIdToken: boolean, keepRefresh?: string) => {
    const acct = opts.accounts[email] ?? {};
    const token = rand();
    access.set(token, { email, expires: Date.now() + self.accessTokenSeconds * 1000 });
    let rt = keepRefresh;
    if (!rt && !acct.noRefreshToken) { rt = rand(); refresh.set(rt, { email, provider, valid: true }); }
    if (keepRefresh && self.rotate) { refresh.get(keepRefresh)!.valid = false; rt = rand(); refresh.set(rt, { email, provider, valid: true }); }
    const idToken = includeIdToken ? `${b64({ alg: 'none' })}.${b64({ email, ...(acct.unverified ? { email_verified: false } : provider === 'google' ? { email_verified: true } : {}), name: acct.name, sub: email })}.x` : undefined;
    return { access_token: token, token_type: 'Bearer', expires_in: self.accessTokenSeconds, scope: `openid email profile ${scope}`, ...(rt ? { refresh_token: rt } : {}), ...(idToken ? { id_token: idToken } : {}) };
  };

  const readBody = (req: IncomingMessage) => new Promise<string>((resolve) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => resolve(b)); });
  const json = (res: ServerResponse, status: number, body: object) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };

  const server = createServer(async (req, res) => {
    const u = new URL(req.url ?? '/', 'http://localhost');
    const [, provider = '', action = ''] = u.pathname.split('/');
    if (!['google', 'microsoft'].includes(provider)) { res.writeHead(404).end(); return; }

    if (req.method === 'GET' && action === 'authorize') {
      const q = u.searchParams;
      if (q.get('client_id') !== opts.clientId || q.get('response_type') !== 'code' || q.get('code_challenge_method') !== 'S256' || !q.get('code_challenge') || !q.get('state')) {
        res.writeHead(400, { 'content-type': 'text/plain' }).end('invalid_request'); return;
      }
      const redirectUri = q.get('redirect_uri') ?? '';
      const back = (params: Record<string, string>) => `${redirectUri}?${new URLSearchParams({ ...params, state: q.get('state')! })}`;
      const rows = Object.entries(opts.accounts)
        .filter(([email]) => (provider === 'google' ? email.endsWith('@gmail.test') : !email.endsWith('@gmail.test')))
        .map(([email, a]) => {
          const scope = a.withoutMailScope ? 'openid email profile' : q.get('scope') ?? '';
          const code = mint({ provider, email, redirectUri, challenge: q.get('code_challenge')!, scope });
          return `<li><a href="${escapeHtml(back({ code }))}">Continue as <b>${escapeHtml(email)}</b></a></li>`;
        }).join('');
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><meta charset="utf-8"><title>Fake ${provider} sign-in</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:420px;margin:3rem auto;padding:0 1rem}li{margin:.6rem 0}.note{color:#666;font-size:.85rem}</style>
<h1>Sign in to ${provider === 'google' ? 'Google' : 'Microsoft'} (practice)</h1>
<p>NiansMail wants to read and send mail for the account you choose.</p>
<ul>${rows}<li><a href="${escapeHtml(back({ error: 'access_denied' }))}">Cancel</a></li></ul>
<p class="note">This is a fake sign-in page on your own machine. Nothing here is a real account.</p>`);
      return;
    }

    if (req.method === 'POST' && action === 'token') {
      const f = new URLSearchParams(await readBody(req));
      const grant = f.get('grant_type') ?? '';
      tokenRequests.push({ provider, grant });
      if (f.get('client_id') !== opts.clientId || f.get('client_secret') !== opts.clientSecret) { json(res, 401, { error: 'invalid_client' }); return; }
      if (grant === 'authorization_code') {
        const c = codes.get(f.get('code') ?? '');
        if (!c || c.used || c.provider !== provider || c.redirectUri !== f.get('redirect_uri')) { json(res, 400, { error: 'invalid_grant' }); return; }
        c.used = true;
        const verifier = f.get('code_verifier') ?? '';
        if (!verifier || createHash('sha256').update(verifier).digest('base64url') !== c.challenge) { json(res, 400, { error: 'invalid_grant' }); return; }
        json(res, 200, issue(provider, c.email, c.scope, true)); return;
      }
      if (grant === 'refresh_token') {
        const r = refresh.get(f.get('refresh_token') ?? '');
        if (!r || !r.valid || r.provider !== provider) { json(res, 400, { error: 'invalid_grant' }); return; }
        json(res, 200, issue(provider, r.email, MAIL_SCOPE[provider]!, false, f.get('refresh_token')!)); return;
      }
      json(res, 400, { error: 'unsupported_grant_type' }); return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(opts.port ?? 0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`, tokenRequests,
    get accessTokenSeconds() { return self.accessTokenSeconds; }, set accessTokenSeconds(v: number) { self.accessTokenSeconds = v; },
    get rotateRefreshTokens() { return self.rotate; }, set rotateRefreshTokens(v: boolean) { self.rotate = v; },
    issueCode: ({ provider, email, redirectUri, challenge, scope }) => mint({ provider, email, redirectUri, challenge, scope: scope ?? MAIL_SCOPE[provider]! }),
    isValidAccessToken: (email, token) => { const t = access.get(token); return Boolean(t && t.email === email && t.expires > Date.now()); },
    revokeRefreshTokens: (email) => { for (const r of refresh.values()) if (r.email === email) r.valid = false; },
    expireAccessTokens: () => { for (const t of access.values()) t.expires = 0; },
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}
