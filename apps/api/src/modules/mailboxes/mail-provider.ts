import { Injectable } from '@nestjs/common';
import { ImapFlow } from 'imapflow';
import { createTransport } from 'nodemailer';
import { isIP, Socket } from 'node:net';
import type { MailSecurity, ProtocolCheck } from '@niansmail/shared';

/**
 * One server to check. `ip` is the address already vetted by resolveMailHost; `host` is kept only for the TLS name.
 * `password` is what proves the login: a password, or, when `oauth` is true, an access token from Google or Microsoft. Either
 * way it is a secret, so it is masked out of anything shown or logged.
 */
export interface VerifyTarget { host: string; ip: string; port: number; security: MailSecurity; username: string; password: string; oauth?: boolean }
export interface VerifyOptions {
  /** Require a certificate a normal browser would trust. Only off in development and tests. */
  strictTls: boolean;
  timeoutMs: number;
}

/**
 * Talks to one kind of mail account. Today that is checking a connection; sending and reading replies join this
 * contract in M6. Abstract so tests and future providers (Gmail and Microsoft sign-in) plug in without touching callers.
 */
export abstract class MailProvider {
  abstract verifySmtp(target: VerifyTarget, opts: VerifyOptions): Promise<ProtocolCheck>;
  abstract verifyImap(target: VerifyTarget, opts: VerifyOptions): Promise<ProtocolCheck>;
  abstract send(target: VerifyTarget, message: OutgoingMessage, opts: VerifyOptions): Promise<SendResult>;
}

/** One plain-text email. `to` is a single address: nothing here sends to lists. */
export interface OutgoingMessage {
  from: { name?: string | null; address: string };
  to: string;
  subject: string;
  text: string;
  headers?: Record<string, string>;
}
export interface SendResult { ok: boolean; messageId?: string; message?: string; detail?: string }

const CERT_CODES = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'CERT_HAS_EXPIRED', 'CERT_NOT_YET_VALID', 'ERR_TLS_CERT_ALTNAME_INVALID', 'HOSTNAME_MISMATCH',
]);

/**
 * Server replies can repeat what was sent. Remove the password and any address before showing or keeping one.
 * The reply comes from a server a user chose, so it can be enormous: it is cut down before anything else runs, and the
 * address masking works token by token (linear time). A regular expression over the whole text can take minutes on a
 * long reply with no spaces and would freeze the server.
 */
export function sanitizeDetail(text: unknown, password: string): string | undefined {
  if (typeof text !== 'string' || !text.trim()) return undefined;
  let out = text.slice(0, 600);
  if (password.length >= 3) out = out.split(password).join('[hidden]');
  out = out
    .split(/([\s<>"',;]+)/)
    .map((token) => { const at = token.indexOf('@'); return at > 0 && at < token.length - 1 ? '[address]' : token; })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  return out.slice(0, 160) || undefined;
}

interface ErrLike { code?: unknown; responseCode?: unknown; response?: unknown; responseText?: unknown; authenticationFailed?: unknown; message?: unknown }

/** Turns a library error into something a person can act on. Never includes the password. */
export function describeConnectionError(err: unknown, protocol: 'smtp' | 'imap', t: Pick<VerifyTarget, 'host' | 'port' | 'password' | 'oauth'>): ProtocolCheck {
  const e = (err ?? {}) as ErrLike;
  const code = typeof e.code === 'string' ? e.code : '';
  const detail = sanitizeDetail(e.responseText ?? e.response ?? e.message, t.password);
  const where = `${t.host}:${t.port}`;
  const msg = String(e.message ?? '');
  const fail = (message: string): ProtocolCheck => ({ ok: false, message, ...(detail ? { detail } : {}) });

  // nodemailer reports most network failures as code ESOCKET with the real cause only in the message, so both are read.
  const hay = `${code} ${msg}`;

  if (e.authenticationFailed === true || code === 'EAUTH' || (typeof e.responseCode === 'number' && [530, 534, 535].includes(e.responseCode))) {
    return fail(t.oauth
      ? 'The mail server did not accept the sign-in. Connect the mailbox again. If it keeps failing, check that your account allows mail programs to sign in.'
      : 'The mail server did not accept the username and password. Gmail, Outlook and Yahoo need an app password, not your normal password.');
  }
  if (CERT_CODES.has(code) || /self[- ]signed|unable to verify|unable to get (local )?issuer|certificate|altname|hostname\/ip does not match/i.test(hay)) {
    return fail(`${t.host} did not present a security certificate we can trust, so the connection was refused for your safety.`);
  }
  if (code === 'ERR_SSL_WRONG_VERSION_NUMBER' || /wrong version number|packet length too long|unknown protocol/i.test(hay)) {
    return fail(`${where} is not using SSL on this port. Try STARTTLS, or the SSL port (${protocol === 'smtp' ? '465' : '993'}).`);
  }
  if (/ECONNREFUSED/.test(hay)) return fail(`${where} refused the connection. Check the port number and that the server allows outside connections.`);
  if (/ETIMEDOUT|ESOCKETTIMEDOUT|timed? ?out/i.test(hay)) return fail(`${where} did not answer in time. Check the server name and port, and that a firewall is not blocking it.`);
  if (/ECONNRESET|EPIPE|socket hang up|closed unexpectedly|connection closed/i.test(hay)) return fail(`${where} closed the connection. Check that the port and the SSL or STARTTLS setting match what your provider says.`);
  if (/ENOTFOUND|EAI_AGAIN/.test(hay)) return fail(`We could not find a mail server called ${t.host}. Check the spelling.`);
  if (code === 'ESTARTTLS' || /starttls/i.test(hay)) return fail(`${t.host} would not switch to an encrypted connection (STARTTLS). Try the SSL option and port, or check the port.`);
  return fail(`We could not complete the ${protocol.toUpperCase()} check with ${where}.`);
}

const tlsName = (host: string) => (isIP(host) ? undefined : host);

/**
 * A hard wall-clock limit for one operation. The libraries' own timeouts restart whenever a byte arrives, so a server that
 * sends one byte every few seconds could hold a check open for as long as it likes; this cuts it off and closes the socket.
 */
async function withDeadline<T>(ms: number, run: (socket: Socket) => Promise<T>, onTimeout: () => T, abort: () => void = () => undefined): Promise<T> {
  const socket = new Socket();
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<T>((resolve) => { timer = setTimeout(() => { socket.destroy(); abort(); resolve(onTimeout()); }, ms); });
  try {
    return await Promise.race([run(socket), expired]);
  } finally {
    if (timer) clearTimeout(timer);
    socket.destroy();
  }
}

const TOO_SLOW: ProtocolCheck = { ok: false, message: 'The mail server took too long to finish answering. Check the server name and port, and try again.' };
/** A server that is still talking after this has had long enough; the per-phase timeouts are shorter. */
const overall = (o: VerifyOptions) => Math.round(o.timeoutMs * 1.5);
const MAX_SMTP_REPLY = 64 * 1024;

/** What a refused send means, by the SMTP command the server refused. Falls back to the connection wording. */
export function describeSendError(err: unknown, t: Pick<VerifyTarget, 'host' | 'port' | 'password' | 'oauth'>): ProtocolCheck {
  const e = (err ?? {}) as { command?: unknown; responseCode?: unknown; response?: unknown };
  const code = typeof e.responseCode === 'number' ? e.responseCode : 0;
  const command = typeof e.command === 'string' ? e.command : '';
  if (code >= 400 && code < 600 && command !== 'AUTH PLAIN' && command !== 'AUTH LOGIN' && !/AUTH/.test(command)) {
    const detail = sanitizeDetail(e.response, t.password);
    const message = command === 'RCPT TO' ? 'The mail server refused the recipient address.'
      : command === 'MAIL FROM' ? 'The mail server refused the sender address. Many providers only allow the address of the account itself.'
      : code >= 500 ? 'The mail server refused the message.' : 'The mail server could not take the message right now. Try again shortly.';
    return { ok: false, message, ...(detail ? { detail } : {}) };
  }
  return describeConnectionError(err, 'smtp', t);
}

@Injectable()
export class SmtpImapProvider extends MailProvider {
  /** `socket` is created by the caller so it can be destroyed at the deadline; nodemailer connects it and upgrades it to TLS. */
  private transport(t: VerifyTarget, o: VerifyOptions, socket: Socket) {
    return createTransport({
      host: t.ip, port: t.port, secure: t.security === 'ssl', requireTLS: t.security === 'starttls', ignoreTLS: false, socket,
      auth: t.oauth ? { type: 'OAuth2', user: t.username, accessToken: t.password } : { user: t.username, pass: t.password },
      tls: { servername: tlsName(t.host), rejectUnauthorized: o.strictTls, minVersion: 'TLSv1.2' },
      connectionTimeout: o.timeoutMs, greetingTimeout: o.timeoutMs, socketTimeout: o.timeoutMs, maxResponseSize: MAX_SMTP_REPLY,
      logger: false, disableFileAccess: true, disableUrlAccess: true,
    });
  }

  async send(t: VerifyTarget, m: OutgoingMessage, o: VerifyOptions): Promise<SendResult> {
    return withDeadline<SendResult>(overall(o), async (socket) => {
      const transporter = this.transport(t, o, socket);
      try {
        const info = await transporter.sendMail({
          from: { name: m.from.name ?? '', address: m.from.address }, to: m.to, subject: m.subject, text: m.text, headers: m.headers,
          envelope: { from: m.from.address, to: [m.to] },
          // The message is built from fields, never from raw text, and nodemailer encodes each one. These switches keep it from
          // reading files or URLs named in the message.
          disableFileAccess: true, disableUrlAccess: true,
        });
        if (info.rejected.length > 0) return { ok: false, message: 'The mail server refused the recipient address.' };
        return { ok: true, messageId: info.messageId };
      } catch (err) {
        const r = describeSendError(err, t);
        return { ok: false, message: r.message, ...(r.detail ? { detail: r.detail } : {}) };
      } finally {
        transporter.close();
      }
    }, () => ({ ok: false, message: TOO_SLOW.message }));
  }

  async verifySmtp(t: VerifyTarget, o: VerifyOptions): Promise<ProtocolCheck> {
    return withDeadline<ProtocolCheck>(overall(o), async (socket) => {
      const transporter = this.transport(t, o, socket);
      try {
        await transporter.verify();
        return { ok: true };
      } catch (err) {
        return describeConnectionError(err, 'smtp', t);
      } finally {
        transporter.close();
      }
    }, () => TOO_SLOW);
  }

  async verifyImap(t: VerifyTarget, o: VerifyOptions): Promise<ProtocolCheck> {
    const client = new ImapFlow({
      host: t.ip, port: t.port, secure: t.security === 'ssl', doSTARTTLS: t.security === 'starttls',
      auth: t.oauth ? { user: t.username, accessToken: t.password } : { user: t.username, pass: t.password },
      servername: tlsName(t.host),
      tls: { rejectUnauthorized: o.strictTls, minVersion: 'TLSv1.2' },
      connectionTimeout: o.timeoutMs, greetingTimeout: o.timeoutMs, socketTimeout: o.timeoutMs,
      // A login needs a few short lines. The library's defaults accept up to 1 GB per line and 2 GB per response, which a hostile
      // server could use to exhaust memory, so everything is capped far below anything a real login produces.
      maxLineLength: 64 * 1024, maxLiteralSize: 256 * 1024, maxResponseSize: 1024 * 1024, maxResponseTokens: 5000,
      logger: false, verifyOnly: true,
    });
    // An error event with no listener would crash the process; the failure is reported through connect() instead.
    client.on('error', () => undefined);
    const closeClient = () => { try { client.close(); } catch { /* already closed */ } };
    return withDeadline<ProtocolCheck>(overall(o), async () => {
      try {
        await client.connect();
        return { ok: true };
      } catch (err) {
        return describeConnectionError(err, 'imap', t);
      } finally {
        closeClient();
      }
    }, () => TOO_SLOW, closeClient);
  }
}
