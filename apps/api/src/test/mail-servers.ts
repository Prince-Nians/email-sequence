import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { createServer as createTlsServer, type TLSSocket } from 'node:tls';
import { SMTPServer } from 'smtp-server';

/**
 * Small local mail servers for tests, bound to loopback only. They use smtp-server's bundled self-signed "localhost"
 * certificate, which exists for exactly this. Nothing here is a credential for anything real.
 */
// Tests run from the API package folder, where smtp-server is installed.
const requireCjs = createRequire(`${process.cwd()}/package.json`);
const tlsDefaults = (requireCjs('smtp-server/lib/tls-options') as (o: object) => { key: string; cert: string })({});

export interface TestServer { port: number; close: () => Promise<void>; /** Change the password the server accepts, to simulate the user changing it at their provider. */ setPassword: (p: string) => void }

/** Decides whether an access token is good for a user. Used to fake Gmail and Outlook's token sign-in (XOAUTH2). */
export type TokenCheck = (username: string, accessToken: string) => boolean;

export interface SmtpOptions {
  username: string; password: string; secure?: boolean; /** Default: any free port. */ port?: number;
  /** Also accept `AUTH XOAUTH2` when this says the token is good for the user. */
  acceptToken?: TokenCheck;
  /** Recipient addresses the server refuses with 550, to test how a refusal is reported. */
  rejectRecipients?: string[];
}

export interface CapturedMessage {
  /** The envelope: what the sending program told the server, which can differ from the headers. */
  envelopeFrom: string; envelopeTo: string[]; raw: string; receivedAt: Date;
}
export interface ParsedMessage { headers: Record<string, string>; from: string; to: string; subject: string; text: string }

/** RFC 2047 encoded words, as used in subject and name headers: =?UTF-8?B?...?= (base64) and =?UTF-8?Q?...?= (quoted-printable). */
function decodeWords(value: string): string {
  return value
    .replace(/(=\?[^?]+\?[bBqQ]\?[^?]*\?=)\s+(?==\?)/g, '$1')
    .replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, (_all, _charset: string, kind: string, text: string) =>
      kind.toUpperCase() === 'B' ? Buffer.from(text, 'base64').toString('utf8') : decodeQuotedPrintable(text.replace(/_/g, ' ')));
}

/** Just enough MIME reading for plain-text messages: unfolds headers, decodes encoded words and the body encoding. */
/** Quoted-printable: "=" followed by two hex digits is a byte, and "=" at the end of a line joins it to the next. */
function decodeQuotedPrintable(body: string): string {
  const bytes = Buffer.from(body.replace(/=\r?\n/g, ''), 'latin1');
  const out: number[] = [];
  for (let i = 0; i < bytes.length; i++) {
    const hex = bytes.subarray(i + 1, i + 3).toString('latin1');
    if (bytes[i] === 0x3d && /^[0-9a-fA-F]{2}$/.test(hex)) { out.push(parseInt(hex, 16)); i += 2; } else out.push(bytes[i]!);
  }
  return Buffer.from(out).toString('utf8');
}

export function parseMessage(raw: string): ParsedMessage {
  const split = raw.search(/\r?\n\r?\n/);
  const head = split >= 0 ? raw.slice(0, split) : raw;
  const body = split >= 0 ? raw.slice(split).replace(/^\r?\n\r?\n/, '') : '';
  const headers: Record<string, string> = {};
  for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  const encoding = (headers['content-transfer-encoding'] ?? '').toLowerCase();
  const text = encoding === 'quoted-printable' ? decodeQuotedPrintable(body) : encoding === 'base64' ? Buffer.from(body, 'base64').toString('utf8') : body;
  return { headers, from: decodeWords(headers.from ?? ''), to: decodeWords(headers.to ?? ''), subject: decodeWords(headers.subject ?? ''), text: text.replace(/\r\n/g, '\n') };
}

/** A real SMTP server (nodemailer's) that accepts one login. `secure: true` = SSL from the first byte, otherwise STARTTLS. */
export async function startSmtp({ username, password, secure = false, port, rejectRecipients = [], acceptToken }: SmtpOptions): Promise<TestServer & { logins: string[]; messages: CapturedMessage[] }> {
  const logins: string[] = [];
  const messages: CapturedMessage[] = [];
  const creds = { password };
  const server = new SMTPServer({
    secure, logger: false, authOptional: false, name: 'localhost', ...tlsDefaults,
    authMethods: acceptToken ? ['PLAIN', 'LOGIN', 'XOAUTH2'] : ['PLAIN', 'LOGIN'],
    onRcptTo(address, _session, cb) {
      if (rejectRecipients.includes(address.address)) cb(Object.assign(new Error('Mailbox unavailable: user unknown'), { responseCode: 550 }));
      else cb();
    },
    onData(stream, session, cb) {
      const chunks: Buffer[] = [];
      stream.on('data', (c: Buffer) => chunks.push(c));
      stream.on('end', () => {
        messages.push({ envelopeFrom: session.envelope.mailFrom ? session.envelope.mailFrom.address : '', envelopeTo: session.envelope.rcptTo.map((r) => r.address), raw: Buffer.concat(chunks).toString('utf8'), receivedAt: new Date() });
        cb();
      });
    },
    onAuth(auth, _session, cb) {
      logins.push(`${auth.method}:${auth.username}`);
      const bearer = auth.method === 'XOAUTH2' ? (auth as { accessToken?: string }).accessToken : undefined;
      if (bearer !== undefined) {
        if (acceptToken?.(auth.username ?? '', bearer)) cb(null, { user: auth.username });
        else cb(Object.assign(new Error('Invalid login'), { responseCode: 535 }));
        return;
      }
      if (auth.username === username && auth.password === creds.password) cb(null, { user: auth.username });
      else cb(Object.assign(new Error('Invalid login'), { responseCode: 535 }));
    },
  });
  await new Promise<void>((resolve) => server.listen(port ?? 0, '127.0.0.1', resolve));
  return { port: (server.server.address() as AddressInfo).port, logins, messages, setPassword: (p) => { creds.password = p; }, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

export interface ImapOptions { username: string; password: string; /** Default: any free port. */ port?: number; /** Also accept AUTHENTICATE XOAUTH2 when this says the token is good for the user. */ acceptToken?: TokenCheck }

/**
 * Just enough of IMAP over TLS for a client to connect and log in: capability, ID, LOGIN, AUTHENTICATE PLAIN, LOGOUT.
 * `commands` records each command word (never arguments, which carry the password).
 */
export async function startFakeImap({ username, password: initialPassword, port, acceptToken }: ImapOptions): Promise<TestServer & { commands: string[] }> {
  const commands: string[] = [];
  const creds = { password: initialPassword };
  const sockets = new Set<TLSSocket>();
  const server = createTlsServer({ key: tlsDefaults.key, cert: tlsDefaults.cert }, (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => undefined);
    socket.write('* OK IMAP4rev1 test server ready\r\n');
    let buffer = '';
    let awaitingPlain: { tag: string; mech: string } | null = null;

    /** PLAIN is \0user\0password. XOAUTH2 is user=...\x01auth=Bearer ...\x01\x01. */
    const credentialOk = (mech: string, b64: string): boolean => {
      const raw = Buffer.from(b64, 'base64').toString('utf8');
      if (mech === 'XOAUTH2') {
        const user = /user=([^\x01]*)/.exec(raw)?.[1] ?? '';
        const token = /auth=Bearer ([^\x01]*)/.exec(raw)?.[1] ?? '';
        return Boolean(acceptToken?.(user, token));
      }
      const [, user, pass] = raw.split('\0');
      return user === username && pass === creds.password;
    };

    const finishLogin = (tag: string, ok: boolean) =>
      socket.write(ok ? `${tag} OK [CAPABILITY IMAP4rev1] Logged in\r\n` : `${tag} NO [AUTHENTICATIONFAILED] Invalid credentials\r\n`);

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let nl: number;
      while ((nl = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 2);
        if (awaitingPlain) {
          const { tag, mech } = awaitingPlain;
          awaitingPlain = null;
          finishLogin(tag, credentialOk(mech, line));
          continue;
        }
        const [tag = '*', cmd = '', ...rest] = line.split(' ');
        const word = cmd.toUpperCase();
        commands.push(word);
        if (word === 'CAPABILITY') socket.write(`* CAPABILITY IMAP4rev1 AUTH=PLAIN${acceptToken ? ' AUTH=XOAUTH2' : ''} ID\r\n${tag} OK CAPABILITY completed\r\n`);
        else if (word === 'ID') socket.write(`* ID ("name" "test")\r\n${tag} OK ID completed\r\n`);
        else if (word === 'LOGIN') {
          const unq = (s = '') => s.replace(/^"|"$/g, '').replace(/\\(.)/g, '$1');
          finishLogin(tag, unq(rest[0]) === username && unq(rest.slice(1).join(' ')) === creds.password);
        } else if (word === 'AUTHENTICATE') {
          const mech = (rest[0] ?? '').toUpperCase();
          const initial = rest[1];
          if (initial) finishLogin(tag, credentialOk(mech, initial));
          else { awaitingPlain = { tag, mech }; socket.write('+ \r\n'); }
        } else if (word === 'LOGOUT') { socket.write(`* BYE bye\r\n${tag} OK LOGOUT completed\r\n`); socket.end(); }
        else socket.write(`${tag} OK ${word} completed\r\n`);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(port ?? 0, '127.0.0.1', resolve));
  return {
    port: (server.address() as AddressInfo).port, commands, setPassword: (p) => { creds.password = p; },
    close: () => new Promise<void>((resolve) => { for (const s of sockets) s.destroy(); server.close(() => resolve()); }),
  };
}
