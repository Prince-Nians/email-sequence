import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A stand-in for the two read-only Twilio calls a connection check makes (the account, and the numbers on it), for tests and
 * for trying the SMS connection on your own machine with no real Twilio account. It checks the Basic login the way Twilio
 * does. Bound to loopback only; every SID and token here is made up.
 */
export interface FakeTwilioAccount { token: string; status?: string; type?: 'Full' | 'Trial'; numbers: { number: string; sms?: boolean }[] }
export interface FakeTwilio {
  url: string;
  accounts: Record<string, FakeTwilioAccount>;
  /** Every request, in order, with the login result. The token itself is never recorded. */
  requests: { method: string; url: string; login: 'ok' | 'wrong' | 'missing' | 'not-basic' }[];
  /** How the next answers go wrong, if at all. */
  mode: 'normal' | 'busy' | 'error' | 'garbage' | 'huge' | 'redirect';
  close(): Promise<void>;
}

export async function startFakeTwilio(opts: { accounts: Record<string, FakeTwilioAccount>; port?: number; /** Another fake that shares this server (the practice MyOperator, in development). It answers first if the request is its own. */ extra?: (req: IncomingMessage, res: ServerResponse) => Promise<boolean> }): Promise<FakeTwilio> {
  const self: FakeTwilio = { url: '', accounts: opts.accounts, requests: [], mode: 'normal', close: async () => undefined };
  const server = createServer(async (req, res) => {
    if (opts.extra && await opts.extra(req, res)) return;
    const u = new URL(req.url ?? '/', 'http://localhost');
    const m = /^\/2010-04-01\/Accounts\/(AC[0-9a-fA-F]{32})(\/IncomingPhoneNumbers)?\.json$/.exec(u.pathname.replace('/IncomingPhoneNumbers.json', '/IncomingPhoneNumbers.json'))
      ?? /^\/2010-04-01\/Accounts\/(AC[0-9a-fA-F]{32})\/IncomingPhoneNumbers\.json$/.exec(u.pathname);
    const auth = req.headers.authorization;
    const isNumbers = u.pathname.endsWith('/IncomingPhoneNumbers.json');
    const sid = m?.[1] ?? '';
    const acct = opts.accounts[sid];
    let login: FakeTwilio['requests'][number]['login'] = 'missing';
    if (auth) {
      if (!auth.startsWith('Basic ')) login = 'not-basic';
      else {
        const [user, pass] = Buffer.from(auth.slice(6), 'base64').toString('utf8').split(':');
        login = acct && user === sid && pass === acct.token ? 'ok' : 'wrong';
      }
    }
    self.requests.push({ method: req.method ?? '', url: req.url ?? '', login });
    const send = (status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };

    if (self.mode === 'busy') return send(429, { message: 'Too many requests' });
    if (self.mode === 'error') return send(503, { message: 'Service unavailable' });
    if (self.mode === 'garbage') return send(200, '<html>not json</html>');
    if (self.mode === 'huge') return send(200, JSON.stringify({ status: 'active', pad: 'x'.repeat(300_000) }));
    if (self.mode === 'redirect') { res.writeHead(302, { location: 'http://127.0.0.1:1/elsewhere' }); res.end(); return; }
    if (!m || login !== 'ok' || !acct) return send(401, { code: 20003, message: 'Authenticate', status: 401 });
    if (!isNumbers) return send(200, { sid, status: acct.status ?? 'active', type: acct.type ?? 'Full', friendly_name: 'Practice account' });
    const wanted = u.searchParams.get('PhoneNumber');
    return send(200, {
      incoming_phone_numbers: acct.numbers.filter((n) => !wanted || n.number === wanted).map((n) => ({ phone_number: n.number, capabilities: { sms: n.sms ?? true, voice: true } })),
    });
  });
  await new Promise<void>((resolve) => server.listen(opts.port ?? 0, '127.0.0.1', resolve));
  self.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  self.close = () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); });
  return self;
}
