import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A stand-in for the three MyOperator WhatsApp calls this app makes (list phone numbers, list templates, send a message), shaped
 * after MyOperator's published Postman collection, for tests and for trying WhatsApp on your own machine with no real account.
 * It models the documented behaviour, not MyOperator itself. Bound to loopback; every key and id here is made up.
 */
export interface FakeMyOperatorAccount {
  apiKey: string; companyId: string; wabaId: string; phoneNumberId: string;
  templates: { name: string; language?: string; category?: string; text?: string }[];
}
export interface FakeMyOperator {
  accounts: FakeMyOperatorAccount[];
  /** Every request, with the login result. The key itself is never recorded. */
  requests: { method: string; url: string; login: 'ok' | 'wrong-key' | 'wrong-company' | 'missing' }[];
  /** Messages the fake accepted, as the provider received them. */
  sent: { to: string; phoneNumberId: string; data: { type: string; language?: string; context: Record<string, unknown> } }[];
  mode: 'normal' | 'noBalance' | 'busy' | 'error' | 'garbage' | 'huge' | 'redirect' | 'oddList' | 'closedWindow';
  /** Handles a request if it is for /chat/...; returns false for anything else so another fake can answer. */
  handle(req: IncomingMessage, res: ServerResponse): Promise<boolean>;
}

export function createFakeMyOperator(accounts: FakeMyOperatorAccount[]): FakeMyOperator {
  const readBody = (req: IncomingMessage) => new Promise<string>((resolve) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => resolve(b)); });
  const self: FakeMyOperator = {
    accounts, requests: [], sent: [], mode: 'normal',
    async handle(req, res) {
      const u = new URL(req.url ?? '/', 'http://localhost');
      if (!u.pathname.startsWith('/chat/')) return false;
      const send = (status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };

      const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
      const company = req.headers['x-myop-company-id'];
      const byKey = accounts.find((a) => a.apiKey === bearer);
      const acct = byKey && byKey.companyId === company ? byKey : undefined;
      const login = !bearer ? 'missing' : !byKey ? 'wrong-key' : !acct ? 'wrong-company' : 'ok';
      self.requests.push({ method: req.method ?? '', url: req.url ?? '', login });
      const body = req.method === 'POST' ? await readBody(req) : '';

      if (self.mode === 'busy') { send(429, { status: 'error', message: 'Too many requests' }); return true; }
      if (self.mode === 'error') { send(503, { status: 'error', message: 'Unavailable' }); return true; }
      if (self.mode === 'garbage') { send(200, '<html>not json</html>'); return true; }
      if (self.mode === 'huge') { send(200, JSON.stringify({ data: { results: [], pad: 'x'.repeat(1_100_000) } })); return true; }
      if (self.mode === 'redirect') { res.writeHead(302, { location: 'http://127.0.0.1:1/elsewhere' }); res.end(); return true; }
      if (login === 'missing' || login === 'wrong-key') { send(401, { status: 'error', code: '401', message: 'Invalid API key' }); return true; }
      if (login === 'wrong-company' || !acct) { send(403, { status: 'error', code: '403', message: 'Invalid company ID!' }); return true; }

      if (req.method === 'GET' && u.pathname === '/chat/phonenumbers') {
        if (self.mode === 'oddList') { send(200, { status: 'success', data: { something: 'else' } }); return true; }
        const results = u.searchParams.get('waba_id') === acct.wabaId ? [{ phone_number_id: acct.phoneNumberId, phone_number_status: 'connected', onboarding_status: 'completed' }] : [];
        send(200, { status: 'success', code: '200', data: { count: results.length, next: null, previous: null, results } });
        return true;
      }
      if (req.method === 'GET' && u.pathname === '/chat/templates') {
        const results = u.searchParams.get('waba_id') === acct.wabaId
          ? acct.templates.map((t) => ({ name: t.name, language: t.language ?? 'en', category: t.category ?? 'utility', waba_template_status: 'approved', components: [{ type: 'BODY', text: t.text ?? 'Hello' }] }))
          : [];
        send(200, { status: 'success', code: '200', data: { count: results.length, next: null, previous: null, results } });
        return true;
      }
      if (req.method === 'POST' && u.pathname === '/chat/messages') {
        let b: { phone_number_id?: unknown; customer_country_code?: unknown; customer_number?: unknown; data?: { type?: string; language?: string; context?: Record<string, unknown> } };
        try { b = JSON.parse(body); } catch { send(400, { status: 'error', message: 'Invalid JSON' }); return true; }
        if (self.mode === 'noBalance') { send(400, { status: 'error', code: 'CHAT_4001', message: 'Insufficient Balance' }); return true; }
        if (b.phone_number_id !== acct.phoneNumberId) { send(400, { status: 'error', code: 'CHAT_0306', message: 'Phone number does not exist' }); return true; }
        if (typeof b.customer_country_code !== 'string' || !/^\d{1,3}$/.test(b.customer_country_code) || typeof b.customer_number !== 'string' || !/^\d{4,14}$/.test(b.customer_number)) {
          send(400, { status: 'error', code: 'invalid', message: 'Missing required fields or Invalid Input', error: { customer_number: ['Invalid'] } }); return true;
        }
        const d = b.data;
        if (d?.type === 'template') {
          if (!acct.templates.some((t) => t.name === d.context?.template_name)) { send(400, { status: 'error', message: 'Template not associated with this company' }); return true; }
        } else if (d?.type === 'text') {
          if (self.mode === 'closedWindow') { send(400, { status: 'error', message: 'Customer service window is closed' }); return true; }
          if (typeof d.context?.body !== 'string') { send(400, { status: 'error', code: 'invalid', message: 'Missing required fields or Invalid Input' }); return true; }
        } else { send(400, { status: 'error', code: 'invalid', message: 'Missing required fields or Invalid Input' }); return true; }
        self.sent.push({ to: `${b.customer_country_code}${b.customer_number}`, phoneNumberId: acct.phoneNumberId, data: d as FakeMyOperator['sent'][number]['data'] });
        send(200, { status: 'success', code: '200', message: 'Message Sent', data: { message_id: `wamid.FAKE${self.sent.length}`, conversaton_id: 'conv-1' } });
        return true;
      }
      send(404, { status: 'error', message: 'Not found' });
      return true;
    },
  };
  return self;
}

export async function startFakeMyOperator(opts: { accounts: FakeMyOperatorAccount[]; port?: number }): Promise<FakeMyOperator & { url: string; close(): Promise<void> }> {
  const fake = createFakeMyOperator(opts.accounts);
  const server = createServer((req, res) => { void fake.handle(req, res).then((done) => { if (!done) { res.writeHead(404); res.end(); } }); });
  await new Promise<void>((resolve) => server.listen(opts.port ?? 0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return Object.assign(fake, { url, close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }) });
}
