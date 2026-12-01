'use client';

import { isOAuthProvider, MAX_MAILBOXES_PER_WORKSPACE, OAUTH_PROVIDER_LABEL, updateMailboxSchema, type MailboxCheckResult, type MailboxDto } from '@niansmail/shared';
import { Loader2, Mail, MoreHorizontal, Pause, Play, Plus, RefreshCw } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { IconTile } from '@/components/ui/empty-state';
import { FormField, PasswordField } from '@/components/ui/form-field';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { CheckResult, checkFromError, ConnectMailboxDialog } from './connect-dialog';
import { canConnectAnother, relativeTime } from './format';
import { useMailboxes } from './hooks';
import { describeNotConnected } from './oauth';
import { useOAuthSignIn } from './use-oauth-sign-in';

const GRID = 'md:grid-cols-[minmax(0,2.2fr)_minmax(0,1.1fr)_minmax(0,0.8fr)_minmax(0,1fr)_auto]';

function StatusBadge({ m }: { m: MailboxDto }) {
  if (m.status === 'connected') return <Badge tone="ok">Connected</Badge>;
  if (m.status === 'paused') return <Badge>Paused</Badge>;
  return <Badge tone="danger">Needs attention</Badge>;
}

/** A small "more" menu. Closes on outside click and Escape. */
function RowMenu({ label, items }: { label: string; items: { label: string; onClick: () => void; danger?: boolean }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <Button variant="ghost" size="sm" aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}><MoreHorizontal className="size-4" aria-hidden /></Button>
      {open && (
        <div id={id} role="menu" className="pop-in absolute left-0 top-full z-20 mt-1 w-48 rounded-lg md:left-auto md:right-0 border border-line bg-surface p-1 shadow-pop">
          {items.map((it) => (
            <button key={it.label} type="button" role="menuitem" onClick={() => { setOpen(false); it.onClick(); }}
              className={cn('flex w-full rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-sunken', it.danger && 'text-danger hover:bg-danger-bg')}>{it.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

function EditDialog({ m, path, onClose, onSaved }: { m: MailboxDto; path: (p?: string) => string; onClose: () => void; onSaved: (msg: string) => void }) {
  const [name, setName] = useState(m.fromName ?? '');
  const [limit, setLimit] = useState(String(m.dailyLimit));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setError(null);
    const parsed = updateMailboxSchema.safeParse({ fromName: name.trim() === '' ? null : name, dailyLimit: limit });
    if (!parsed.success) { setErrors(Object.fromEntries(parsed.error.issues.map((i) => [i.path.join('.') || 'form', i.message]))); return; }
    setErrors({}); setBusy(true);
    try { await api<MailboxDto>(path(`/${m.id}`), { method: 'PATCH', body: parsed.data }); onSaved(`Saved changes to ${m.email}.`); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Something went wrong. Try again.'); }
    finally { setBusy(false); }
  };
  return (
    <form noValidate className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <FormField label="Sender name" value={name} onChange={(e) => setName(e.target.value)} error={errors.fromName} placeholder="Sam at Acme" hint="Shown to the people you email." />
      <FormField label="Emails per day" inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value)} error={errors.dailyLimit ?? errors.form} hint="Raise this slowly. Sending a lot from a new mailbox at once often lands in spam." />
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</Button></div>
    </form>
  );
}

function PasswordDialog({ m, path, onClose, onSaved }: { m: MailboxDto; path: (p?: string) => string; onClose: () => void; onSaved: (msg: string) => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MailboxCheckResult | null>(null);
  const submit = async () => {
    if (!password) { setError('Enter the new password.'); return; }
    setBusy(true); setError(null); setResult(null);
    try { await api<MailboxDto>(path(`/${m.id}/credentials`), { method: 'PUT', body: { password } }); setPassword(''); onSaved(`Updated the password for ${m.email}.`); }
    catch (e) { setResult(checkFromError(e)); setError(e instanceof ApiError ? e.message : 'Something went wrong. Try again.'); }
    finally { setBusy(false); }
  };
  return (
    <form noValidate className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <PasswordField label="New password or app password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
      {result && <CheckResult result={result} />}
      {error && <p role="alert" className="text-sm text-ink-2">{error}</p>}
      <p className="text-xs text-ink-3">The new password is checked against both servers first, and only saved if it works. The old one is replaced and never shown.</p>
      <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Checking…' : 'Check and save'}</Button></div>
    </form>
  );
}

type Modal = { kind: 'connect' } | { kind: 'edit'; m: MailboxDto } | { kind: 'password'; m: MailboxDto } | null;

export function MailboxesView() {
  const { path, mailboxes, error, loading, reload, canManage } = useMailboxes();
  const [modal, setModal] = useState<Modal>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const done = (text: string) => { setModal(null); setNotice({ tone: 'ok', text }); reload(); };
  const fail = (e: unknown) => setNotice({ tone: 'error', text: e instanceof ApiError ? e.message : 'Something went wrong. Try again.' });
  // Signing a Google or Microsoft mailbox in again, for example after the provider stopped honouring the old sign-in.
  const signIn = useOAuthSignIn(path, (r) => {
    if (r.status === 'connected') done(r.message ?? `Signed in again as ${r.email ?? 'the mailbox'}.`);
    else setNotice({ tone: r.status === 'denied' ? 'ok' : 'error', text: describeNotConnected(r) });
  });

  type Outcome = string | { tone: 'ok' | 'error'; text: string };
  const act = async (m: MailboxDto, fn: () => Promise<Outcome>) => {
    setBusyId(m.id); setNotice(null);
    try { const o = await fn(); setNotice(typeof o === 'string' ? { tone: 'ok', text: o } : o); reload(); } catch (e) { fail(e); } finally { setBusyId(null); }
  };
  const check = (m: MailboxDto) => act(m, async (): Promise<Outcome> => {
    const r = await api<{ mailbox: MailboxDto; result: MailboxCheckResult }>(path(`/${m.id}/test`), { method: 'POST', body: {} });
    return r.result.ok ? `${m.email} is working: it can send and read replies.` : { tone: 'error', text: `${m.email} has a problem. ${r.mailbox.statusMessage ?? ''}` };
  });
  const pause = (m: MailboxDto, paused: boolean) => act(m, async () => { await api(path(`/${m.id}/${paused ? 'pause' : 'resume'}`), { method: 'POST', body: {} }); return paused ? `Paused ${m.email}. It will not send until you resume it.` : `Resumed ${m.email}.`; });
  const remove = (m: MailboxDto) => {
    const text = isOAuthProvider(m.provider)
      ? `Remove ${m.email}? NiansMail's saved sign-in is erased and campaigns can no longer send from it. This does not remove NiansMail's access in your ${OAUTH_PROVIDER_LABEL[m.provider]} account: you can do that under connected apps in that account. You can connect it again later.`
      : `Remove ${m.email}? Its saved password is erased and campaigns can no longer send from it. You can connect it again later.`;
    if (!window.confirm(text)) return;
    void act(m, async () => { await api(path(`/${m.id}`), { method: 'DELETE' }); return `Removed ${m.email}.`; });
  };

  const connectButton = canManage ? <Button onClick={() => setModal({ kind: 'connect' })}>Connect mailbox</Button> : null;

  return (
    <>
      {signIn.waiting && (
        <p role="status" className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink-2">
          <Loader2 className="size-4 animate-spin" aria-hidden />Finish signing in with {OAUTH_PROVIDER_LABEL[signIn.waiting]} in the window that opened.
          <button type="button" onClick={signIn.cancel} className="font-medium text-brand-700 hover:underline">Cancel</button>
        </p>
      )}
      {signIn.error && <p role="alert" className="mb-4 rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger">{signIn.error}</p>}
      {notice && (
        <p role={notice.tone === 'error' ? 'alert' : 'status'} className={cn('mb-4 rounded-lg border px-3 py-2 text-sm', notice.tone === 'ok' ? 'border-ok/30 bg-ok-bg text-ok' : 'border-danger/30 bg-danger-bg text-danger')}>{notice.text}</p>
      )}
      {loading && <Card className="p-5"><div className="grid gap-3"><Skeleton className="h-6 w-1/3" /><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /></div></Card>}
      {error && !mailboxes && (
        <Card className="p-6 text-sm"><p role="alert" className="text-danger">{error}</p><Button className="mt-3" variant="secondary" size="sm" onClick={reload}>Try again</Button></Card>
      )}
      {mailboxes && mailboxes.length === 0 && (
        <Card className="flex flex-col items-center px-6 py-14 text-center">
          <IconTile icon={Mail} size="lg" />
          <h2 className="mt-5 font-display t-h5">No mailboxes connected</h2>
          <p className="mt-1 max-w-md text-sm text-ink-2">Connect at least one mailbox before you launch a campaign. Each mailbox gets its own daily limit and is checked for sending and for reading replies.</p>
          <div className="mt-5">{connectButton ?? <p className="text-sm text-ink-3">Ask an admin or member to connect one.</p>}</div>
        </Card>
      )}
      {mailboxes && mailboxes.length > 0 && (
        <>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-2">{mailboxes.length} {mailboxes.length === 1 ? 'mailbox' : 'mailboxes'} connected</p>
          {canConnectAnother(canManage, mailboxes.length)
            ? <Button onClick={() => setModal({ kind: 'connect' })}><Plus className="size-4" aria-hidden />Connect another mailbox</Button>
            : canManage && <p className="text-sm text-ink-3">A workspace can have up to {MAX_MAILBOXES_PER_WORKSPACE} mailboxes. Remove one to connect another.</p>}
        </div>
        {/* Not overflow-hidden: a row's "more" menu hangs below the last row and would be cut off. The header rounds its own corners instead. */}
        <Card>
          <div className={cn('hidden gap-4 rounded-t-lg border-b border-line bg-canvas px-5 py-2.5 text-xs font-medium text-ink-3 md:grid', GRID)}>
            <span>Mailbox</span><span>Status</span><span>Daily limit</span><span>Last checked</span><span className="w-[7.5rem]"><span className="sr-only">Actions</span></span>
          </div>
          <ul>
            {mailboxes.map((m) => (
              <li key={m.id} className={cn('grid items-center gap-x-4 gap-y-2 border-b border-line px-5 py-3.5 last:border-b-0', GRID)}>
                <div className="min-w-0">
                  <p className="truncate font-medium">{m.email}</p>
                  <p className="truncate text-xs text-ink-3">{m.fromName ? `${m.fromName} · ` : ''}{isOAuthProvider(m.provider) ? `Signed in with ${OAUTH_PROVIDER_LABEL[m.provider]}` : m.smtp.host}</p>
                  {m.status === 'error' && m.statusMessage && <p className="mt-1 text-sm text-danger">{m.statusMessage}</p>}
                </div>
                <div><StatusBadge m={m} /></div>
                <p className="text-sm"><span className="md:hidden text-ink-3">Daily limit: </span>{m.dailyLimit} a day</p>
                <p className="text-sm text-ink-2"><span className="md:hidden text-ink-3">Last checked: </span>{relativeTime(m.lastCheckedAt)}</p>
                <div className="flex w-[7.5rem] items-center justify-end gap-0.5">
                  {busyId === m.id ? <Loader2 className="mr-2 size-4 animate-spin text-ink-3" aria-label="Working" /> : (
                    <>
                      <Button variant="ghost" size="sm" aria-label={`Check ${m.email} now`} title="Check the connection now" onClick={() => void check(m)}><RefreshCw className="size-4" aria-hidden /></Button>
                      {canManage && (
                        <Button variant="ghost" size="sm" aria-label={`${m.status === 'paused' ? 'Resume' : 'Pause'} ${m.email}`} title={m.status === 'paused' ? 'Resume sending' : 'Pause sending'} onClick={() => void pause(m, m.status !== 'paused')}>
                          {m.status === 'paused' ? <Play className="size-4" aria-hidden /> : <Pause className="size-4" aria-hidden />}
                        </Button>
                      )}
                      {canManage && <RowMenu label={`More actions for ${m.email}`} items={[
                        { label: 'Edit name and limit', onClick: () => setModal({ kind: 'edit', m }) },
                        // A signed-in mailbox has no password to change; what goes stale is the sign-in, so that is what is offered.
                        isOAuthProvider(m.provider)
                          ? { label: `Sign in with ${OAUTH_PROVIDER_LABEL[m.provider]} again`, onClick: () => void signIn.start(m.provider as 'google' | 'microsoft') }
                          : { label: 'Update password', onClick: () => setModal({ kind: 'password', m }) },
                        { label: 'Remove mailbox', danger: true, onClick: () => remove(m) },
                      ]} />}
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Card>
        </>
      )}
      <p className="mt-4 max-w-2xl text-sm text-ink-3">Emails sent today and a health score appear here once campaigns start sending. Health will be based on bounce and complaint rates from your own sends, not a prediction of inbox placement.</p>

      {canManage && <ConnectMailboxDialog open={modal?.kind === 'connect'} onClose={() => setModal(null)} path={path} onConnected={(m) => done(`Connected ${m.email}.`)} />}
      <Dialog open={modal?.kind === 'edit'} onClose={() => setModal(null)} title="Edit mailbox" description={modal?.kind === 'edit' ? modal.m.email : undefined}>
        {modal?.kind === 'edit' && <EditDialog m={modal.m} path={path} onClose={() => setModal(null)} onSaved={done} />}
      </Dialog>
      <Dialog open={modal?.kind === 'password'} onClose={() => setModal(null)} title="Update password" description={modal?.kind === 'password' ? modal.m.email : undefined}>
        {modal?.kind === 'password' && <PasswordDialog m={modal.m} path={path} onClose={() => setModal(null)} onSaved={done} />}
      </Dialog>
    </>
  );
}
