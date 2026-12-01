import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { loadConfig } from '../../common/config';

/**
 * Where each provider is reached. One object shared by the provider clients and the service, so tests can point them at fakes.
 * Production always uses the providers' own addresses; CHANNELS_DEV_BASE (development only, refused in production) points both
 * at the practice servers on this machine.
 */
@Injectable()
export class ChannelSettings {
  private readonly dev = loadConfig().CHANNELS_DEV_BASE;
  twilioBase: string = this.dev ?? 'https://api.twilio.com';
  myoperatorBase: string = this.dev ?? 'https://publicapi.myoperator.co';
  timeoutMs = 10_000;
}

export interface CheckResult {
  ok: boolean;
  /** Plain words. When `ok`, an optional note worth knowing (a trial account's limits). Never text from Twilio. */
  message: string | null;
}

const accountSchema = z.object({ status: z.string().max(40), type: z.string().max(40).optional() });
const numbersSchema = z.object({
  incoming_phone_numbers: z.array(z.object({ phone_number: z.string(), capabilities: z.object({ sms: z.boolean().optional() }).partial().optional() })).max(50),
});
const MAX_RESPONSE = 256 * 1024;

const WRONG = 'Twilio did not accept this Account SID and Auth Token. Copy them again from the Twilio console.';
const UNREACHABLE = 'We could not reach Twilio. Try again in a moment.';
const BUSY = 'Twilio could not answer right now. Try again in a moment.';

/**
 * Checks a Twilio account with two read-only calls: the account itself (are the SID and token right, is it active) and the
 * numbers it owns (is this one of them, and can it send SMS). Nothing is sent and nothing is bought. The address is fixed in
 * code, the Account SID in the path was validated to `AC` plus 32 hex characters, and the token goes only in the
 * Authorization header of a request to Twilio: never in a URL, a log line or an answer.
 */
@Injectable()
export class TwilioClient {
  private readonly log = new Logger('Twilio');
  constructor(private readonly settings: ChannelSettings) {}

  private async get(path: string, accountSid: string, authToken: string): Promise<{ status: number; body: unknown } | 'unreachable'> {
    let res: Response;
    try {
      res = await fetch(`${this.settings.twilioBase}${path}`, {
        redirect: 'error', signal: AbortSignal.timeout(this.settings.timeoutMs),
        headers: { accept: 'application/json', authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}` },
      });
    } catch { return 'unreachable'; }
    const text = await res.text();
    if (text.length > MAX_RESPONSE) return { status: res.status, body: undefined }; // too big to be what Twilio sends: read as nothing
    let body: unknown;
    try { body = JSON.parse(text); } catch { body = undefined; }
    return { status: res.status, body };
  }

  async check(input: { accountSid: string; authToken: string; phoneNumber: string }): Promise<CheckResult> {
    const { accountSid, authToken, phoneNumber } = input;
    const account = await this.get(`/2010-04-01/Accounts/${accountSid}.json`, accountSid, authToken);
    if (account === 'unreachable') return { ok: false, message: UNREACHABLE };
    if (account.status === 401 || account.status === 403 || account.status === 404) return { ok: false, message: WRONG };
    if (account.status === 429 || account.status >= 500) return { ok: false, message: BUSY };
    const a = accountSchema.safeParse(account.body);
    if (account.status !== 200 || !a.success) {
      this.log.warn({ event: 'twilio.unexpected_answer', status: account.status });
      return { ok: false, message: 'Twilio sent an answer we could not read. Try again, and if it keeps failing, check the details in the Twilio console.' };
    }
    if (a.data.status !== 'active') {
      const state = ['suspended', 'closed'].includes(a.data.status) ? a.data.status : 'not active';
      return { ok: false, message: `This Twilio account is ${state}. Fix that in the Twilio console first.` };
    }

    const q = new URLSearchParams({ PhoneNumber: phoneNumber, PageSize: '5' });
    const numbers = await this.get(`/2010-04-01/Accounts/${accountSid}/IncomingPhoneNumbers.json?${q.toString()}`, accountSid, authToken);
    if (numbers === 'unreachable') return { ok: false, message: UNREACHABLE };
    if (numbers.status === 401 || numbers.status === 403) return { ok: false, message: WRONG };
    if (numbers.status === 429 || numbers.status >= 500) return { ok: false, message: BUSY };
    const n = numbersSchema.safeParse(numbers.body);
    if (numbers.status !== 200 || !n.success) return { ok: false, message: 'Twilio sent an answer we could not read. Try again in a moment.' };
    const mine = n.data.incoming_phone_numbers.find((p) => p.phone_number === phoneNumber);
    if (!mine) return { ok: false, message: 'That number is not on this Twilio account. Use a number you bought in Twilio, written like +15551234567.' };
    if (mine.capabilities?.sms === false) return { ok: false, message: 'That Twilio number cannot send SMS. Pick a number with SMS turned on, or turn it on in the Twilio console.' };

    return {
      ok: true,
      message: a.data.type === 'Trial'
        ? 'This is a Twilio trial account: it can only text numbers you have verified with Twilio, and every message starts with a trial notice.'
        : null,
    };
  }
}
