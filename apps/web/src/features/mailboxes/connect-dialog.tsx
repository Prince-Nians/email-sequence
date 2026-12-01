'use client';

import {
  connectMailboxSchema, PROVIDER_PRESETS, type MailboxCheckResult, type MailboxDto, type MailSecurity, type OAuthAvailability, type ProviderPreset,
} from '@niansmail/shared';
import { AlertCircle, ArrowLeft, CheckCircle2, ChevronRight, Loader2, Mail, Server } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label, Select } from '@/components/ui/field';
import { FormField, PasswordField } from '@/components/ui/form-field';
import { useRemote } from '@/features/leads/hooks';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { checkRows } from './format';
import { describeNotConnected } from './oauth';
import { OAuthButtons } from './oauth-buttons';
import { useOAuthSignIn } from './use-oauth-sign-in';

const SECURITY_LABEL: Record<MailSecurity, string> = { ssl: 'SSL/TLS (usually port 465 or 993)', starttls: 'STARTTLS (usually port 587 or 143)' };

/** The two lines "Sending" and "Reading replies", each saying whether it worked and, if not, what to do. */
export function CheckResult({ result }: { result: MailboxCheckResult }) {
  return (
    <ul className="grid gap-2" aria-live="polite">
      {checkRows(result).map((r) => (
        <li key={r.key} className={cn('flex gap-2.5 rounded-lg border p-3 text-sm', r.ok ? 'border-ok/30 bg-ok-bg' : 'border-danger/30 bg-danger-bg')}>
          {r.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden /> : <AlertCircle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />}
          <span>
            <span className="block font-medium">{r.label}: {r.ok ? 'works' : 'did not work'}</span>
            {!r.ok && <span className="block text-ink-2">{r.message}</span>}
            {!r.ok && r.detail && <span className="mt-1 block text-xs text-ink-3">The server said: {r.detail}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** A failed connection comes back as a 400 whose details are the two check results. */
export function checkFromError(e: unknown): MailboxCheckResult | null {
  if (!(e instanceof ApiError)) return null;
  const d = e.details as Partial<MailboxCheckResult> | undefined;
  return d && typeof d === 'object' && d.smtp && d.imap ? (d as MailboxCheckResult) : null;
}

interface ServerForm { host: string; port: string; security: MailSecurity }
const toServer = (s: ProviderPreset['smtp']): ServerForm => ({ host: s.host, port: String(s.port), security: s.security });

function ServerFields({ legend, value, onChange, errors, prefix }: { legend: string; value: ServerForm; onChange: (s: ServerForm) => void; errors: Record<string, string>; prefix: 'smtp' | 'imap' }) {
  return (
    <fieldset className="grid gap-3 rounded-lg border border-line p-3">
      <legend className="px-1 text-sm font-medium">{legend}</legend>
      <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
        <FormField label="Server" value={value.host} onChange={(e) => onChange({ ...value, host: e.target.value })} error={errors[`${prefix}.host`]} placeholder="mail.yourdomain.com" autoCapitalize="none" spellCheck={false} />
        <FormField label="Port" inputMode="numeric" value={value.port} onChange={(e) => onChange({ ...value, port: e.target.value })} error={errors[`${prefix}.port`]} />
      </div>
      <div>
        <Label htmlFor={`${prefix}-security`}>Encryption</Label>
        <Select id={`${prefix}-security`} value={value.security} onChange={(e) => onChange({ ...value, security: e.target.value as MailSecurity })}>
          {(Object.keys(SECURITY_LABEL) as MailSecurity[]).map((k) => <option key={k} value={k}>{SECURITY_LABEL[k]}</option>)}
        </Select>
      </div>
    </fieldset>
  );
}

function Flow({ path, onConnected, onClose }: { path: (p?: string) => string; onConnected: (m: MailboxDto) => void; onClose: () => void }) {
  const [preset, setPreset] = useState<ProviderPreset | null>(null);
  const [email, setEmail] = useState('');
  const [fromName, setFromName] = useState('');
  const [password, setPassword] = useState('');
  const [dailyLimit, setDailyLimit] = useState('30');
  const [smtp, setSmtp] = useState<ServerForm>({ host: '', port: '587', security: 'starttls' });
  const [imap, setImap] = useState<ServerForm>({ host: '', port: '993', security: 'ssl' });
  const [showServers, setShowServers] = useState(false);
  const [busy, setBusy] = useState<'test' | 'connect' | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [result, setResult] = useState<MailboxCheckResult | null>(null);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);

  // Which of "Continue with Google / Microsoft" this server can do, and the sign-in itself, in a small window.
  const { data: availability } = useRemote<OAuthAvailability>(`oauth-availability:${path()}`, () => api<OAuthAvailability>(path('/oauth')));
  const signIn = useOAuthSignIn(path, async (r) => {
    if (r.status === 'connected' && r.mailbox) {
      try { onConnected(await api<MailboxDto>(path(`/${r.mailbox}`))); } catch { setNotice({ error: true, text: 'The mailbox was connected, but we could not load it. Close this and reload the page.' }); }
    } else setNotice({ error: r.status !== 'denied', text: describeNotConnected(r) });
  });

  const choose = (p: ProviderPreset) => {
    setPreset(p); setSmtp(toServer(p.smtp)); setImap(toServer(p.imap)); setShowServers(p.id === 'custom');
    setResult(null); setErrors({}); setFormError(null);
  };

  const payload = () => ({ email, password, fromName: fromName || undefined, dailyLimit, smtp, imap });
  const validate = () => {
    const r = connectMailboxSchema.safeParse(payload());
    if (r.success) { setErrors({}); return r.data; }
    const next: Record<string, string> = {};
    for (const i of r.error.issues) next[i.path.join('.')] ??= i.message;
    setErrors(next);
    // Server problems are hidden behind a disclosure: open it so the message is seen.
    if (Object.keys(next).some((k) => k.startsWith('smtp.') || k.startsWith('imap.'))) setShowServers(true);
    return null;
  };

  const run = async (kind: 'test' | 'connect') => {
    setFormError(null);
    const data = validate();
    if (!data) return;
    setBusy(kind); setResult(null);
    try {
      if (kind === 'test') setResult(await api<MailboxCheckResult>(path('/test'), { body: { email: data.email, password: data.password, smtp: data.smtp, imap: data.imap } }));
      else { const m = await api<MailboxDto>(path(), { body: data }); setPassword(''); onConnected(m); }
    } catch (e) {
      const check = checkFromError(e);
      if (check) setResult(check);
      setFormError(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
      if (e instanceof ApiError && Object.keys(e.fields).length) setErrors(e.fields);
    } finally { setBusy(null); }
  };

  if (!preset) {
    const allReady = availability?.google === true && availability.microsoft === true;
    return (
      <div>
        <OAuthButtons availability={availability} waiting={signIn.waiting} onStart={(p) => { setNotice(null); void signIn.start(p); }} />
        {signIn.waiting && (
          <p role="status" className="mt-2 text-sm text-ink-2">Finish signing in in the window that opened. <button type="button" onClick={signIn.cancel} className="font-medium text-brand-700 hover:underline">Cancel</button></p>
        )}
        {(signIn.error || notice) && (
          <p role="alert" className={cn('mt-2 text-sm', signIn.error || notice?.error ? 'text-danger' : 'text-ink-2')}>{signIn.error ?? notice?.text}</p>
        )}

        <div className="my-5 flex items-center gap-3 text-xs text-ink-3" role="separator" aria-label="or"><span className="h-px flex-1 bg-line" />or connect with an app password<span className="h-px flex-1 bg-line" /></div>
        <ul className="grid gap-2">
          {PROVIDER_PRESETS.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => choose(p)} className="flex w-full items-center gap-3 rounded-lg border border-line p-3 text-left transition-colors hover:border-brand-500/60 hover:bg-brand-50">
                <span className="grid size-9 shrink-0 place-items-center rounded-md bg-sunken text-ink-2">{p.id === 'custom' ? <Server className="size-4" aria-hidden /> : <Mail className="size-4" aria-hidden />}</span>
                <span className="flex-1 font-medium">{p.label}</span>
                <ChevronRight className="size-4 text-ink-3" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-4 rounded-lg bg-canvas p-3 text-sm text-ink-2">
          {availability && !allReady
            ? <p>Continue with Google and Microsoft need app credentials from Google and Microsoft, which whoever runs this NiansMail adds once. Until then, connect with an app password: it works for Gmail, Outlook and most providers, and the password is stored encrypted.</p>
            : <p>Signing in with Google or Microsoft never shows us your password. An app password works for any provider, and is stored encrypted.</p>}
        </div>
      </div>
    );
  }

  return (
    <form noValidate className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void run('connect'); }}>
      <button type="button" onClick={() => { setPreset(null); setResult(null); }} className="-mb-1 flex w-fit items-center gap-1.5 text-sm text-ink-2 hover:text-ink"><ArrowLeft className="size-3.5" aria-hidden />{preset.label}</button>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Email address" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} placeholder="you@yourdomain.com" autoFocus />
        <FormField label="Sender name (optional)" value={fromName} onChange={(e) => setFromName(e.target.value)} error={errors.fromName} placeholder="Sam at Acme" hint="Shown to the people you email." />
      </div>
      <div>
        <PasswordField label={preset.id === 'custom' ? 'Password' : 'App password'} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password} />
        <p className="mt-1.5 text-xs text-ink-3">{preset.passwordHelp}</p>
      </div>

      <div>
        <button type="button" aria-expanded={showServers} onClick={() => setShowServers((s) => !s)} className="text-sm font-medium text-brand-700 hover:underline">{showServers ? 'Hide' : 'Show'} server settings</button>
        {showServers && (
          <div className="mt-3 grid gap-3">
            <ServerFields legend="Sending (SMTP)" prefix="smtp" value={smtp} onChange={setSmtp} errors={errors} />
            <ServerFields legend="Reading replies (IMAP)" prefix="imap" value={imap} onChange={setImap} errors={errors} />
          </div>
        )}
      </div>

      <div className="max-w-xs">
        <FormField label="Emails per day" inputMode="numeric" value={dailyLimit} onChange={(e) => setDailyLimit(e.target.value)} error={errors.dailyLimit} hint="Start low, around 30, and raise it over time. New mailboxes that send a lot at once are often marked as spam." />
      </div>

      {result && <CheckResult result={result} />}
      {formError && !result && <p role="alert" className="text-sm text-danger">{formError}</p>}
      {formError && result && !result.ok && <p role="alert" className="text-sm text-ink-2">{formError}</p>}

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
        <Button type="button" variant="ghost" onClick={onClose} disabled={busy !== null}>Cancel</Button>
        <Button type="button" variant="secondary" onClick={() => void run('test')} disabled={busy !== null}>{busy === 'test' ? <><Loader2 className="size-4 animate-spin" aria-hidden />Testing…</> : 'Test connection'}</Button>
        <Button type="submit" disabled={busy !== null}>{busy === 'connect' ? <><Loader2 className="size-4 animate-spin" aria-hidden />Connecting…</> : 'Connect mailbox'}</Button>
      </div>
      <p className="-mt-2 text-xs text-ink-3">Connecting checks the login for sending and for reading replies. Nothing is saved unless both work. Your password is stored encrypted and is never shown again.</p>
    </form>
  );
}

export function ConnectMailboxDialog({ open, onClose, path, onConnected }: { open: boolean; onClose: () => void; path: (p?: string) => string; onConnected: (m: MailboxDto) => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Connect a mailbox" description="Where does the email account you will send from live?">
      {/* Mounted only while open, so a closed dialog never keeps a typed password in memory. */}
      {open && <Flow path={path} onConnected={onConnected} onClose={onClose} />}
    </Dialog>
  );
}
