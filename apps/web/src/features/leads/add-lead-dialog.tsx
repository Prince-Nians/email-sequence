'use client';

import { emailSchema } from '@niansmail/shared';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { useForm } from '@/features/auth/forms';
import { api } from '@/lib/api';
import type { Meta } from './hooks';

const schema = z.object({
  email: emailSchema,
  firstName: z.string().trim().max(100, 'Use 100 characters or fewer.'),
  lastName: z.string().trim().max(100, 'Use 100 characters or fewer.'),
  company: z.string().trim().max(150, 'Use 150 characters or fewer.'),
  jobTitle: z.string().trim().max(150, 'Use 150 characters or fewer.'),
  tags: z.string().max(500, 'Use fewer tags.'),
});

function Form({ path, meta, onCreated }: { path: (p: string) => string; meta: Meta; onCreated: (name: string) => void }) {
  const f = useForm(schema, { email: '', firstName: '', lastName: '', company: '', jobTitle: '', tags: '' });
  return (
    <form noValidate className="grid gap-4" onSubmit={f.submit(async (v) => {
      const tags = v.tags.split(',').map((t) => t.trim()).filter(Boolean);
      const lead = await api<{ email: string; firstName: string | null }>(path('/leads'), { body: { email: v.email, firstName: v.firstName, lastName: v.lastName, company: v.company, jobTitle: v.jobTitle, ...(tags.length ? { tags } : {}) } });
      onCreated(lead.firstName ?? lead.email);
    })}>
      <FormField label="Email" type="email" autoComplete="off" placeholder="name@company.com" value={f.values.email!} onChange={f.set('email')} onBlur={f.blur('email')} error={f.err('email')} autoFocus />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="First name" value={f.values.firstName!} onChange={f.set('firstName')} onBlur={f.blur('firstName')} error={f.err('firstName')} />
        <FormField label="Last name" value={f.values.lastName!} onChange={f.set('lastName')} onBlur={f.blur('lastName')} error={f.err('lastName')} />
        <FormField label="Company" value={f.values.company!} onChange={f.set('company')} onBlur={f.blur('company')} error={f.err('company')} />
        <FormField label="Job title" value={f.values.jobTitle!} onChange={f.set('jobTitle')} onBlur={f.blur('jobTitle')} error={f.err('jobTitle')} />
      </div>
      <FormField label="Tags" list="add-lead-tags" hint="Separate tags with commas." value={f.values.tags!} onChange={f.set('tags')} error={f.err('tags')} />
      <datalist id="add-lead-tags">{meta.tags.map((t) => <option key={t.id} value={t.name} />)}</datalist>
      {f.formError && <p role="alert" className="text-sm text-danger">{f.formError}</p>}
      <div className="flex justify-end"><Button type="submit" disabled={f.submitting}>{f.submitting ? 'Adding…' : 'Add lead'}</Button></div>
    </form>
  );
}

export function AddLeadDialog({ open, onClose, path, meta, onCreated }: { open: boolean; onClose: () => void; path: (p: string) => string; meta: Meta; onCreated: (name: string) => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Add a lead" description="Only the email is required.">
      {open && <Form path={path} meta={meta} onCreated={onCreated} />}
    </Dialog>
  );
}
