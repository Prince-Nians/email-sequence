/**
 * Fake mail servers for trying mailboxes and test emails on your own machine, with no real account involved.
 *
 *   pnpm --filter @niansmail/api build
 *   pnpm --filter @niansmail/api dev:mailservers
 *
 * Then, with MAIL_DEV_RELAXED=1 in the API's environment (see .env.example), connect a mailbox in the app: choose
 * "Another provider" and use the values printed below. They accept exactly one login and deliver nothing anywhere else:
 * every message sent through them is kept in memory and listed on a test inbox page on this machine.
 *
 * It also runs a practice Twilio (for connecting SMS) and a practice Google and Microsoft sign-in. Add the OAUTH_DEV_BASE and client settings printed below to the API's
 * environment and "Continue with Google" and "Continue with Microsoft" work against it, with two made-up accounts.
 * Never run this where it can be reached from other machines: everything binds to 127.0.0.1.
 */
import { createServer } from 'node:http';
import { startFakeOAuth } from './fake-oauth';
import { createFakeMyOperator } from './fake-myoperator';
import { startFakeTwilio } from './fake-twilio';
import { parseMessage, startFakeImap, startSmtp, type CapturedMessage } from './mail-servers';

const USERNAME = 'demo@mailtest.local';
const PASSWORD = 'demo-app-password';
const INBOX_PORT = 2580;
const OAUTH_PORT = 2590;
const TWILIO_PORT = 2591;
/** A made-up Twilio account for the practice SMS connection. Not a credential for anything real. */
/** A made-up MyOperator account for the practice WhatsApp connection and test. Not a credential for anything real. */
const MYOPERATOR_PRACTICE = { apiKey: 'practice-myoperator-key-0123456789', companyId: 'practice01', wabaId: '2222222222', phoneNumberId: '1111111111' };
const TWILIO_PRACTICE = { sid: `AC${'1234567890abcdef'.repeat(2)}`, token: 'abcdef0123456789'.repeat(2), number: '+15555550100' };
/** Made-up app credentials for the practice sign-in. They are not secret and work only against the fake server below. */
const OAUTH_CLIENT = { id: 'practice-client-id', secret: 'practice-client-secret' };

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function page(messages: CapturedMessage[]): string {
  const items = [...messages].reverse().map((m) => {
    const p = parseMessage(m.raw);
    return `<article><header><h2>${escapeHtml(p.subject || '(no subject)')}</h2>
      <p>From <b>${escapeHtml(p.from)}</b> to <b>${escapeHtml(m.envelopeTo.join(', '))}</b> &middot; ${m.receivedAt.toLocaleTimeString()}${p.headers['x-niansmail-test'] ? ' &middot; <mark>test email</mark>' : ''}</p></header>
      <pre>${escapeHtml(p.text)}</pre></article>`;
  }).join('\n');
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="5"><title>Test inbox</title>
<style>
  body{font:15px/1.5 system-ui,sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem;color:#14141b;background:#fafafb}
  h1{font-size:1.4rem} .note{color:#55556a} article{background:#fff;border:1px solid #ebebf0;border-radius:10px;padding:1rem 1.25rem;margin:1rem 0}
  article h2{font-size:1.05rem;margin:0 0 .25rem} article p{margin:0;color:#55556a;font-size:.85rem} pre{white-space:pre-wrap;font:inherit;margin:.9rem 0 0}
  mark{background:#e5e1ff;color:#4a2fc4;padding:0 .35rem;border-radius:4px}
</style>
<h1>Test inbox</h1>
<p class="note">Everything the app sends through the fake mail server on this machine lands here (${messages.length} so far). Nothing leaves your computer. This page refreshes every 5 seconds.</p>
${items || '<p class="note">Nothing yet. Send a test email from a campaign to see it here.</p>'}`;
}

async function main() {
  const oauth = await startFakeOAuth({
    clientId: OAUTH_CLIENT.id, clientSecret: OAUTH_CLIENT.secret, port: OAUTH_PORT, rotateRefreshTokens: true,
    accounts: { 'alex@gmail.test': { name: 'Alex Gmail' }, 'sam@outlook.test': { name: 'Sam Outlook' } },
  });
  const myoperator = createFakeMyOperator([{ ...MYOPERATOR_PRACTICE, templates: [{ name: 'practice_hello', text: 'Hi {{customer_name}}, this is a practice message from NiansMail.' }] }]);
  const twilio = await startFakeTwilio({ port: TWILIO_PORT, extra: (req, res) => myoperator.handle(req, res), accounts: { [TWILIO_PRACTICE.sid]: { token: TWILIO_PRACTICE.token, numbers: [{ number: TWILIO_PRACTICE.number }] } } });
  // The practice mail servers accept a token only if the practice sign-in issued it for that address.
  const acceptToken = (user: string, token: string) => oauth.isValidAccessToken(user, token);
  const smtp = await startSmtp({ username: USERNAME, password: PASSWORD, port: 2587, acceptToken });
  const imap = await startFakeImap({ username: USERNAME, password: PASSWORD, port: 2993, acceptToken });
  const inbox = createServer((req, res) => {
    if (req.url === '/messages.json') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(smtp.messages.map((m) => ({ ...parseMessage(m.raw), envelopeTo: m.envelopeTo, receivedAt: m.receivedAt }))));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(page(smtp.messages));
  });
  await new Promise<void>((resolve) => inbox.listen(INBOX_PORT, '127.0.0.1', resolve));
  console.log([
    'Fake mail servers are running on this machine only (Ctrl+C to stop).',
    '',
    `  Email address : ${USERNAME}`,
    `  Password      : ${PASSWORD}`,
    `  Sending (SMTP): 127.0.0.1  port ${smtp.port}  encryption STARTTLS`,
    `  Reading (IMAP): 127.0.0.1  port ${imap.port}  encryption SSL/TLS`,
    `  Test inbox    : http://127.0.0.1:${INBOX_PORT}   (what the app sent through it)`,
    '',
    'They use a self-signed certificate, which the API accepts only when MAIL_DEV_RELAXED=1.',
    '',
    'Practice "Continue with Google / Microsoft" (made-up accounts alex@gmail.test and sam@outlook.test). Add to the API environment:',
    `  OAUTH_DEV_BASE=${oauth.url}`,
    `  GOOGLE_CLIENT_ID=${OAUTH_CLIENT.id}  GOOGLE_CLIENT_SECRET=${OAUTH_CLIENT.secret}`,
    `  MICROSOFT_CLIENT_ID=${OAUTH_CLIENT.id}  MICROSOFT_CLIENT_SECRET=${OAUTH_CLIENT.secret}`,
    '  (with MAIL_DEV_RELAXED=1, and the web app running at WEB_ORIGIN, which the sign-in comes back to)',
    '',
    'Practice Twilio, to try "Connect SMS" with no real account. Add to the API environment (and remove it again before using a real Twilio account):',
    `  CHANNELS_DEV_BASE=${twilio.url}`,
    '  then connect SMS with:',
    `    Account SID   : ${TWILIO_PRACTICE.sid}`,
    `    Auth Token    : ${TWILIO_PRACTICE.token}`,
    `    Phone number  : ${TWILIO_PRACTICE.number}`,
    '',
    'Practice WhatsApp (MyOperator), on the same address. Connect WhatsApp with these made-up details; its template is practice_hello:',
    `    API key       : ${MYOPERATOR_PRACTICE.apiKey}`,
    `    Company ID    : ${MYOPERATOR_PRACTICE.companyId}`,
    `    Phone number ID: ${MYOPERATOR_PRACTICE.phoneNumberId}`,
    `    WABA ID       : ${MYOPERATOR_PRACTICE.wabaId}`,
    '  Messages sent to it are kept in memory only; nothing leaves this machine.',
  ].join('\n'));
  const stop = () => { inbox.close(); void Promise.all([smtp.close(), imap.close(), oauth.close(), twilio.close()]).then(() => process.exit(0)); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

void main();
