import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import type { WhatsAppTemplateDto } from '@niansmail/shared';
import { ChannelSettings } from './twilio-client';

/** What a MyOperator account is called by in every request. The key goes in an Authorization header and nowhere else. */
export interface MyOperatorCreds { apiKey: string; companyId: string; phoneNumberId: string; wabaId: string }

/** `confirmed`: the login works and the phone number is on the account. `unconfirmed`: the login was accepted but the answer was not what we expect. */
export type MyOperatorCheck =
  | { outcome: 'confirmed'; message: null }
  | { outcome: 'unconfirmed' | 'refused' | 'unreachable'; message: string };

export interface MyOperatorSend { ok: boolean; messageId?: string; message?: string; code?: string }

const MAX_RESPONSE = 1024 * 1024;
const WRONG = 'MyOperator did not accept this API key and company id. Copy them again from the MyOperator panel.';
const UNREACHABLE = 'We could not reach MyOperator. Try again in a moment.';
const BUSY = 'MyOperator could not answer right now. Try again in a moment.';

/** MyOperator's own error codes, in this app's words. The codes come from its published API reference. */
const CODE_WORDS: Record<string, string> = {
  CHAT_4001: 'Your MyOperator balance is too low to send this message. Top it up in MyOperator.',
  CHAT_0301: 'MyOperator says your WhatsApp Business Account is not approved by Meta yet.',
  CHAT_0302: 'MyOperator says your WhatsApp Business Account is disabled.',
  CHAT_0303: 'MyOperator says this WhatsApp number is disabled.',
  CHAT_0304: 'This WhatsApp number has not been set up with MyOperator yet.',
  CHAT_0305: 'This WhatsApp number is not connected with Meta yet.',
  CHAT_0306: 'MyOperator does not know this phone number id. Check the connection details.',
  CHAT_0004: 'The MyOperator chat service is not active on this account.',
};

const resultsSchema = z.object({ results: z.array(z.record(z.unknown())).max(500) });
/** MyOperator wraps lists as `data: { count, next, previous, results }`; accept the list with or without the wrapper. */
function resultsOf(body: unknown): Record<string, unknown>[] | undefined {
  const inner = (body as { data?: unknown } | null | undefined)?.data ?? body;
  const r = resultsSchema.safeParse(inner);
  return r.success ? r.data.results : undefined;
}
const str = (v: unknown, max: number) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : undefined);

/**
 * The MyOperator WhatsApp calls this app makes, written from its published Postman collection (base address, the
 * `Authorization: Bearer` and `X-MYOP-COMPANY-ID` headers, `GET /chat/phonenumbers`, `GET /chat/templates`, `POST /chat/messages`).
 * It has not been run against MyOperator. The address is fixed in code, ids that go into a request are validated before they
 * get here, redirects are not followed, there is a timeout, and no request or answer body is ever logged.
 */
@Injectable()
export class MyOperatorClient {
  private readonly log = new Logger('MyOperator');
  constructor(private readonly settings: ChannelSettings) {}

  private async call(method: 'GET' | 'POST', path: string, c: Pick<MyOperatorCreds, 'apiKey' | 'companyId'>, body?: unknown): Promise<{ status: number; body: unknown } | 'unreachable'> {
    let res: Response;
    try {
      res = await fetch(`${this.settings.myoperatorBase}${path}`, {
        method, redirect: 'error', signal: AbortSignal.timeout(this.settings.timeoutMs),
        headers: {
          accept: 'application/json', authorization: `Bearer ${c.apiKey}`, 'x-myop-company-id': c.companyId,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch { return 'unreachable'; }
    const text = await res.text();
    if (text.length > MAX_RESPONSE) return { status: res.status, body: undefined };
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { parsed = undefined; }
    return { status: res.status, body: parsed };
  }

  /** A read-only look at the account's phone numbers: does the login work, and is this number (under this WABA) on it. Nothing is sent. */
  async check(c: MyOperatorCreds): Promise<MyOperatorCheck> {
    const q = new URLSearchParams({ limit: '100', offset: '0', waba_id: c.wabaId });
    const r = await this.call('GET', `/chat/phonenumbers?${q.toString()}`, c);
    if (r === 'unreachable') return { outcome: 'unreachable', message: UNREACHABLE };
    if (r.status === 401 || r.status === 403) return { outcome: 'refused', message: WRONG };
    if (r.status === 429 || r.status >= 500) return { outcome: 'unreachable', message: BUSY };
    const results = r.status === 200 ? resultsOf(r.body) : undefined;
    if (!results) {
      this.log.warn({ event: 'myoperator.unexpected_answer', status: r.status });
      return { outcome: 'unconfirmed', message: `MyOperator answered in a way we did not expect (code ${r.status}), so the phone number could not be confirmed.` };
    }
    if (!results.some((n) => String(n.phone_number_id) === c.phoneNumberId)) {
      return { outcome: 'refused', message: 'We could not find that phone number id under that WABA id in this MyOperator account. Check both in the MyOperator panel.' };
    }
    return { outcome: 'confirmed', message: null };
  }

  /** The approved templates, for choosing in a campaign step. */
  async templates(c: MyOperatorCreds): Promise<{ ok: true; templates: WhatsAppTemplateDto[] } | { ok: false; message: string }> {
    const q = new URLSearchParams({ waba_id: c.wabaId, waba_template_status: 'approved', limit: '100', offset: '0' });
    const r = await this.call('GET', `/chat/templates?${q.toString()}`, c);
    if (r === 'unreachable') return { ok: false, message: UNREACHABLE };
    if (r.status === 401 || r.status === 403) return { ok: false, message: WRONG };
    if (r.status === 429 || r.status >= 500) return { ok: false, message: BUSY };
    const results = r.status === 200 ? resultsOf(r.body) : undefined;
    if (!results) return { ok: false, message: 'MyOperator sent a list of templates we could not read.' };
    const templates: WhatsAppTemplateDto[] = [];
    for (const t of results) {
      const name = str(t.name, 512);
      if (!name || !/^[A-Za-z0-9_]+$/.test(name)) continue;
      const components = Array.isArray(t.components) ? (t.components as Record<string, unknown>[]) : [];
      const body = components.find((x) => typeof x?.type === 'string' && x.type.toLowerCase() === 'body');
      templates.push({ name, language: str(t.language, 20) ?? 'en', category: str(t.category, 40) ?? null, bodyText: str(body?.text, 2000) ?? null });
    }
    return { ok: true, templates };
  }

  /** Sends one WhatsApp message (`data` is the template or text part of MyOperator's send call). */
  async send(c: MyOperatorCreds, to: { countryCode: string; number: string }, data: object): Promise<MyOperatorSend> {
    const r = await this.call('POST', '/chat/messages', c, {
      phone_number_id: c.phoneNumberId, customer_country_code: to.countryCode, customer_number: to.number, data, reply_to: null, myop_ref_id: null, // the reference id is optional (null in MyOperator's examples); one of ours could break a length limit there
    });
    if (r === 'unreachable') return { ok: false, message: UNREACHABLE };
    const b = (r.body ?? {}) as { status?: unknown; code?: unknown; message?: unknown; data?: { message_id?: unknown } };
    if (!((r.status === 200 || r.status === 201) && b.status === 'success')) {
      // What MyOperator answered, so a refusal can be understood from the server log: the HTTP status and its short fields. The request
      // (which holds the number and the message) and the key are never logged.
      this.log.warn({ event: 'myoperator.send_not_accepted', httpStatus: r.status, bodyStatus: str(b.status, 20), bodyCode: str(b.code, 40), bodyMessage: str(b.message, 120) });
    }
    if (r.status === 401 || r.status === 403) return { ok: false, message: 'MyOperator did not accept the API key and company id. Replace the connection details.' };
    if (r.status === 429 || r.status >= 500) return { ok: false, message: BUSY };
    if ((r.status === 200 || r.status === 201) && b.status === 'success') {
      return { ok: true, ...(str(b.data?.message_id, 200) ? { messageId: str(b.data?.message_id, 200) } : {}) };
    }
    const code = typeof b.code === 'string' && /^CHAT_\d{4}$/.test(b.code) ? b.code : undefined;
    if (code && CODE_WORDS[code]) return { ok: false, code, message: CODE_WORDS[code] };
    if (r.status === 404 || (typeof b.message === 'string' && /template not associated/i.test(b.message))) return { ok: false, message: 'MyOperator could not find that template in this account. Choose one from the list.' };
    return { ok: false, ...(code ? { code } : {}), message: r.status === 400 ? 'MyOperator refused the message: something in it was not accepted.' : 'MyOperator did not send the message.' };
  }
}
