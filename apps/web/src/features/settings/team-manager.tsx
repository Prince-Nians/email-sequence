'use client';

import { inviteSchema } from '@niansmail/shared';
import { Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Label, Select } from '@/components/ui/field';
import { FormField } from '@/components/ui/form-field';
import { useForm } from '@/features/auth/forms';
import { api, ApiError } from '@/lib/api';

type Role = 'owner' | 'admin' | 'member' | 'viewer';
export interface Member { userId: string; name: string; email: string; role: Role; joinedAt: string }
export interface PendingInvite { id: string; email: string; role: Role; expiresAt: string }

const ROLE_HELP: Record<Role, string> = {
  owner: 'Full control, including billing and deleting the workspace.',
  admin: 'Manages the team, integrations and settings.',
  member: 'Builds campaigns and works leads.',
  viewer: 'Can look, but not change anything.',
};

export function TeamManager({ workspaceId, me, role, members, invitations }: { workspaceId: string; me: string; role: Role; members: Member[]; invitations: PendingInvite[] | null }) {
  const router = useRouter();
  const canManage = role === 'owner' || role === 'admin';
  const owners = members.filter((m) => m.role === 'owner').length;
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const f = useForm(inviteSchema, { email: '', role: 'member' });

  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key); setError(null); setNotice(null);
    try { await fn(); if (ok) setNotice(ok); router.refresh(); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Something went wrong. Try again.'); }
    finally { setBusy(null); }
  };

  return (
    <div className="grid gap-6">
      {canManage && (
        <Card>
          <CardHeader><div><CardTitle>Invite someone</CardTitle><p className="mt-0.5 text-sm text-ink-2">They get an email with a link that works for 7 days.</p></div></CardHeader>
          <form noValidate className="grid gap-4 px-5 pb-5 sm:grid-cols-[1fr_180px_auto] sm:items-start"
            onSubmit={f.submit(async (v) => { await api(`/workspaces/${workspaceId}/invitations`, { body: v }); setNotice(`Invitation sent to ${v.email}.`); setError(null); f.reset({ email: '', role: v.role }); router.refresh(); })}>
            <FormField label="Email" type="email" inputMode="email" placeholder="name@company.com" value={f.values.email!} onChange={f.set('email')} onBlur={f.blur('email')} error={f.err('email')} />
            <div>
              <Label htmlFor="invite-role">Role</Label>
              <Select id="invite-role" value={f.values.role} onChange={(e) => f.set('role')(e as unknown as React.ChangeEvent<HTMLInputElement>)}>
                <option value="admin">Admin</option><option value="member">Member</option><option value="viewer">Viewer</option>
              </Select>
            </div>
            <Button type="submit" className="sm:mt-[26px]" disabled={f.submitting}>{f.submitting ? 'Sending…' : 'Send invitation'}</Button>
          </form>
          <p className="px-5 pb-5 text-xs text-ink-3">{ROLE_HELP[f.values.role as Role]}</p>
          {f.formError && <p role="alert" className="px-5 pb-5 text-sm text-danger">{f.formError}</p>}
        </Card>
      )}

      {notice && <p role="status" className="pop-in rounded-lg border border-ok/30 bg-ok-bg p-3 text-sm text-ok">{notice}</p>}
      {error && <p role="alert" className="pop-in rounded-lg border border-danger/30 bg-danger-bg p-3 text-sm text-danger">{error}</p>}

      <Card className="overflow-hidden">
        <CardHeader><CardTitle>Members <span className="font-normal text-ink-3">({members.length})</span></CardTitle></CardHeader>
        <ul className="divide-y divide-line border-t border-line">
          {members.map((m) => {
            const self = m.userId === me;
            const lockedByRank = role !== 'owner' && m.role === 'owner';
            return (
              <li key={m.userId} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">{m.name.charAt(0).toUpperCase()}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 font-medium">{m.name}{self && <Badge tone="brand">You</Badge>}</span>
                  <span className="block truncate text-sm text-ink-2">{m.email}</span>
                </span>
                {canManage && !self && !lockedByRank ? (
                  <>
                    <label className="sr-only" htmlFor={`role-${m.userId}`}>Role for {m.name}</label>
                    <Select id={`role-${m.userId}`} className="w-32" value={m.role} disabled={busy !== null}
                      onChange={(e) => run(`role-${m.userId}`, () => api(`/workspaces/${workspaceId}/members/${m.userId}`, { method: 'PATCH', body: { role: e.target.value } }), `${m.name} is now ${e.target.value === 'admin' ? 'an' : 'a'} ${e.target.value}.`)}>
                      {role === 'owner' && <option value="owner">Owner</option>}<option value="admin">Admin</option><option value="member">Member</option><option value="viewer">Viewer</option>
                    </Select>
                    <Button variant="ghost" size="sm" aria-label={`Remove ${m.name}`} disabled={busy !== null}
                      onClick={() => { if (window.confirm(`Remove ${m.name} from this workspace? They lose access immediately.`)) void run(`rm-${m.userId}`, () => api(`/workspaces/${workspaceId}/members/${m.userId}`, { method: 'DELETE' }), `${m.name} was removed.`); }}><Trash2 className="size-4" /></Button>
                  </>
                ) : (
                  <>
                    <Badge className="capitalize">{m.role}</Badge>
                    {self && !(m.role === 'owner' && owners <= 1) && <Button variant="ghost" size="sm" disabled={busy !== null}
                      onClick={() => { if (window.confirm('Leave this workspace? You will lose access to its data.')) void run('leave', async () => { await api(`/workspaces/${workspaceId}/members/${m.userId}`, { method: 'DELETE' }); }); }}>Leave</Button>}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </Card>

      {canManage && invitations && (
        <Card className="overflow-hidden">
          <CardHeader><CardTitle>Pending invitations <span className="font-normal text-ink-3">({invitations.length})</span></CardTitle></CardHeader>
          {invitations.length === 0
            ? <p className="border-t border-line px-5 py-6 text-sm text-ink-2">No pending invitations. Invite someone above and they will show up here until they accept.</p>
            : <ul className="divide-y divide-line border-t border-line">
                {invitations.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{i.email}</span><span className="text-sm text-ink-2">Expires {new Date(i.expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}</span></span>
                    <Badge className="capitalize">{i.role}</Badge>
                    <Button variant="ghost" size="sm" disabled={busy !== null} onClick={() => run(`rev-${i.id}`, () => api(`/workspaces/${workspaceId}/invitations/${i.id}`, { method: 'DELETE' }), 'Invitation cancelled.')}>Cancel</Button>
                  </li>
                ))}
              </ul>}
        </Card>
      )}
    </div>
  );
}
