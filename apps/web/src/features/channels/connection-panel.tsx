'use client';

import { PROVIDER_FOR, PROVIDER_LABEL, type ChannelConnectionDto, type ConnectionChannel } from '@niansmail/shared';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FormField, PasswordField } from '@/components/ui/form-field';
import { Skeleton } from '@/components/ui/skeleton';
import { relativeTime } from '@/features/mailboxes/format';
import { CHANNELS } from '@/features/sequence/channels';
import { TONE_CLASS } from '@/features/sequence/step-meta';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { emptyForm, FIELDS, refusalText, validateForm } from './connection-form';
import { connectionFor, useChannelConnections } from './hooks';

const NEEDS: Record<ConnectionChannel, string[]> = {
  sms: [
    'A Twilio account, with its Account SID and Auth Token',
    'A Twilio phone number with SMS turned on',
    'Leads who have agreed to be texted; a reply of STOP opts the lead out (arrives with sending, in M7)',
  ],
  whatsapp: [
    'A MyOperator account with the WhatsApp API switched on, with its API key and company id',
    'The id of your WhatsApp number and of your WhatsApp Business Account',
    'Message templates approved by WhatsApp, and leads who have agreed to be messaged on WhatsApp',
  ],
};

const TODAY: Record<ConnectionChannel, string> = {
  sms: 'Connecting saves your Twilio details and checks them with Twilio. Sending SMS from a campaign, receiving replies and STOP handling arrive in milestone M7, so an SMS step in a campaign cannot send yet.',
  whatsapp: 'Connecting checks your MyOperator details with a read-only look at your phone numbers, then saves them encrypted. In a campaign, a WhatsApp step lets you choose one of your approved templates and send a test message to one number. Sending to leads from a launched campaign, replies and opt-outs arrive in milestone M7, so a campaign cannot send WhatsApp messages to leads yet.',
};

function statusBadge(c: ChannelConnectionDto | undefined) {
  if (!c) return <Badge>Not connected</Badge>;
  if (c.status === 'connected') return <Badge tone="ok">Connected</Badge>;
  if (c.status === 'saved') return <Badge tone="info">Saved, not confirmed</Badge>;
  return <Badge tone="danger">Needs attention</Badge>;
}

/** The page for one of the WhatsApp and SMS channels: what is connected, and the form to connect, replace or remove it. */
export function ConnectionPanel({ channel }: { channel: ConnectionChannel }) {
  const { path, connections, error, loading, reload, canManage } = useChannelConnections();
  const info = CHANNELS[channel];
  const Icon = info.icon;
  const provider = PROVIDER_LABEL[PROVIDER_FOR[channel]];
  const conn = connectionFor(connections, channel);

  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState(() => emptyForm(channel));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'check' | 'remove' | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const showForm = canManage && (editing || (connections !== undefined && !conn));

  const submit = async () => {
    setFormError(null);
    const v = validateForm(channel, values);
    if (!v.ok) { setErrors(v.errors); return; }
    setErrors({}); setBusy('save'); setNotice(null);
    try {
      const saved = await api<ChannelConnectionDto>(path(`/${channel}`), { method: 'PUT', body: v.data });
      setValues(emptyForm(channel)); // the secret is not kept on this page once it has been sent
      setEditing(false);
      setNotice({ ok: true, text: saved.status === 'connected' ? `Connected ${provider}.${saved.statusMessage ? ` ${saved.statusMessage}` : ''}` : `Saved your ${provider} details.` });
      reload();
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setErrors(e.fields);
      setFormError(e instanceof ApiError ? refusalText(e.details, e.message) : 'Something went wrong. Try again.');
    } finally { setBusy(null); }
  };

  const check = async () => {
    setBusy('check'); setNotice(null);
    try {
      const r = await api<{ connection: ChannelConnectionDto; result: { ok: boolean; message: string | null } }>(path(`/${channel}/check`), { method: 'POST', body: {} });
      setNotice(r.result.ok ? { ok: true, text: `${provider} accepted the details.${r.result.message ? ` ${r.result.message}` : ''}` } : { ok: false, text: r.result.message ?? `${provider} did not accept the details.` });
      reload();
    } catch (e) { setNotice({ ok: false, text: e instanceof ApiError ? e.message : 'Something went wrong. Try again.' }); } finally { setBusy(null); }
  };

  const remove = async () => {
    if (!window.confirm(`Remove ${info.label}? The saved ${channel === 'sms' ? 'Auth Token' : 'API key'} is erased and campaigns can no longer use this connection. Your ${provider} account itself is not changed. You can connect it again later.`)) return;
    setBusy('remove'); setNotice(null);
    try { await api(path(`/${channel}`), { method: 'DELETE' }); setNotice({ ok: true, text: `Removed the ${info.label} connection.` }); setEditing(false); reload(); }
    catch (e) { setNotice({ ok: false, text: e instanceof ApiError ? e.message : 'Something went wrong. Try again.' }); } finally { setBusy(null); }
  };

  return (
    <Card className="max-w-2xl p-6">
      <div className="flex items-start gap-4">
        <span className={`grid size-11 shrink-0 place-items-center rounded-lg ${TONE_CLASS[info.tone]}`}><Icon className="size-5" aria-hidden /></span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">{info.label}</h2>
            {connections !== undefined && statusBadge(conn)}
            <span className="text-sm text-ink-3">through {provider}</span>
          </div>
          <p className="mt-1 text-sm text-ink-2">{info.tagline}.</p>
        </div>
      </div>

      {notice && <p role={notice.ok ? 'status' : 'alert'} className={cn('mt-5 rounded-lg border px-3 py-2 text-sm', notice.ok ? 'border-ok/30 bg-ok-bg text-ok' : 'border-danger/30 bg-danger-bg text-danger')}>{notice.text}</p>}

      {loading && <div className="mt-6 grid gap-3"><Skeleton className="h-5 w-1/2" /><Skeleton className="h-10 w-full" /></div>}
      {error && !connections && <p role="alert" className="mt-6 text-sm text-danger">{error} <button type="button" className="font-medium underline" onClick={reload}>Try again</button></p>}

      {conn && !editing && (
        <div className="mt-6">
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
            {conn.phoneNumber && (<><dt className="text-ink-3">Number</dt><dd className="font-medium">{conn.phoneNumber}</dd></>)}
            {conn.accountHint && (<><dt className="text-ink-3">{channel === 'sms' ? 'Twilio account' : 'Company'}</dt><dd className="font-medium">{conn.accountHint}</dd></>)}
            <dt className="text-ink-3">Last checked</dt><dd>{conn.lastCheckedAt ? relativeTime(conn.lastCheckedAt) : 'Not checked'}</dd>
          </dl>
          {conn.statusMessage && <p className={cn('mt-3 text-sm', conn.status === 'error' ? 'text-danger' : 'text-ink-2')}>{conn.statusMessage}</p>}
          {canManage && (
            <div className="mt-5 flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => void check()} disabled={busy !== null}>{busy === 'check' ? <><Loader2 className="size-4 animate-spin" aria-hidden />Checking…</> : 'Check now'}</Button>
              <Button variant="secondary" size="sm" onClick={() => { setEditing(true); setNotice(null); }} disabled={busy !== null}>Replace details</Button>
              <Button variant="ghost" size="sm" onClick={() => void remove()} disabled={busy !== null} className="text-danger hover:bg-danger-bg">Remove</Button>
            </div>
          )}
        </div>
      )}

      {showForm && (
        <form noValidate className="mt-6 grid gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }} autoComplete="off">
          <h3 className="text-sm font-medium">{conn ? `Replace the ${provider} details` : `Connect ${provider}`}</h3>
          {FIELDS[channel].map((f) => {
            const common = { label: f.label, value: values[f.key] ?? '', onChange: (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [f.key]: e.target.value })), error: errors[f.key], hint: f.hint, placeholder: f.placeholder, autoCapitalize: 'none', spellCheck: false, inputMode: f.inputMode } as const;
            return f.secret ? <PasswordField key={f.key} {...common} autoComplete="new-password" /> : <FormField key={f.key} {...common} autoComplete="off" />;
          })}
          {formError && <p role="alert" className="text-sm text-danger">{formError}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={busy !== null}>{busy === 'save' ? <><Loader2 className="size-4 animate-spin" aria-hidden />{channel === 'sms' ? 'Checking with Twilio…' : 'Checking with MyOperator…'}</> : conn ? 'Replace details' : 'Check and connect'}</Button>
            {editing && <Button type="button" variant="ghost" onClick={() => { setEditing(false); setValues(emptyForm(channel)); setErrors({}); setFormError(null); }} disabled={busy !== null}>Cancel</Button>}
          </div>
          <p className="-mt-1 text-xs text-ink-3">{channel === 'sms' ? 'Nothing is saved unless Twilio accepts the details.' : 'Nothing is saved if MyOperator refuses the details. The API key is stored encrypted and never shown again.'}</p>
        </form>
      )}

      {!conn && connections !== undefined && !canManage && <p className="mt-6 text-sm text-ink-2">Ask an admin or the owner of this workspace to connect {info.label}.</p>}

      {!conn && connections !== undefined && (
        <>
          <h3 className="mt-7 text-sm font-medium">What you will need</h3>
          <ul className="mt-2 grid list-disc gap-1.5 pl-5 text-sm text-ink-2">{NEEDS[channel].map((n) => <li key={n}>{n}</li>)}</ul>
        </>
      )}
      <h3 className="mt-7 text-sm font-medium">What works today</h3>
      <p className="mt-2 text-sm text-ink-2">{TODAY[channel]}</p>
    </Card>
  );
}
