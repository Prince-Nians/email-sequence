'use client';

import { updateProfileSchema, updateWorkspaceSchema, type MeResponse } from '@niansmail/shared';
import { Check } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label, Select } from '@/components/ui/field';
import { FormField } from '@/components/ui/form-field';
import { useForm } from '@/features/auth/forms';
import { api } from '@/lib/api';

function Saved({ show }: { show: boolean }) {
  return show ? <span role="status" className="pop-in inline-flex items-center gap-1.5 text-sm text-ok"><Check className="size-4" aria-hidden />Saved</span> : null;
}

export function ProfileForm({ name }: { name: string }) {
  const router = useRouter();
  const f = useForm(updateProfileSchema, { name });
  const [saved, setSaved] = useState(false);
  return (
    <form noValidate className="grid max-w-md gap-4" onSubmit={f.submit(async (v) => { await api<MeResponse>('/me', { method: 'PATCH', body: v }); setSaved(true); router.refresh(); })}>
      <FormField label="Full name" autoComplete="name" value={f.values.name!} onChange={(e) => { setSaved(false); f.set('name')(e); }} onBlur={f.blur('name')} error={f.err('name')} />
      {f.formError && <p role="alert" className="text-sm text-danger">{f.formError}</p>}
      <div className="flex items-center gap-3"><Button type="submit" disabled={f.submitting}>{f.submitting ? 'Saving…' : 'Save changes'}</Button><Saved show={saved} /></div>
    </form>
  );
}

export function WorkspaceForm({ id, name, timezone, canEdit }: { id: string; name: string; timezone: string; canEdit: boolean }) {
  const router = useRouter();
  const f = useForm(updateWorkspaceSchema, { name, timezone });
  const [saved, setSaved] = useState(false);
  const zones = useMemo(() => (typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [timezone]), [timezone]);
  return (
    <form noValidate className="grid max-w-md gap-4" onSubmit={f.submit(async (v) => { await api(`/workspaces/${id}`, { method: 'PATCH', body: v }); setSaved(true); router.refresh(); })}>
      <FormField label="Workspace name" value={f.values.name!} disabled={!canEdit} onChange={(e) => { setSaved(false); f.set('name')(e); }} onBlur={f.blur('name')} error={f.err('name')} />
      <div>
        <Label htmlFor="ws-tz">Time zone</Label>
        <Select id="ws-tz" disabled={!canEdit} value={f.values.timezone} onChange={(e) => { setSaved(false); f.set('timezone')(e as unknown as React.ChangeEvent<HTMLInputElement>); }}>
          {zones.map((z) => <option key={z}>{z}</option>)}
        </Select>
        <p className="mt-1.5 text-xs text-ink-3">The default for sending hours in new campaigns.</p>
      </div>
      {!canEdit && <p className="text-sm text-ink-2">Only owners and admins can change workspace settings.</p>}
      {f.formError && <p role="alert" className="text-sm text-danger">{f.formError}</p>}
      {canEdit && <div className="flex items-center gap-3"><Button type="submit" disabled={f.submitting}>{f.submitting ? 'Saving…' : 'Save changes'}</Button><Saved show={saved} /></div>}
    </form>
  );
}
