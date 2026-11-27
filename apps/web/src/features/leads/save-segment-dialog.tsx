'use client';

import type { Condition } from '@niansmail/shared';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { useForm } from '@/features/auth/forms';
import { api } from '@/lib/api';
import { describe, type CustomFieldDef } from './filter-model';

const schema = z.object({ name: z.string().trim().min(1, 'Enter a segment name.').max(80, 'Use 80 characters or fewer.') });

function Form({ path, condition, customFields, onSaved }: { path: (p: string) => string; condition: Condition | null; customFields: CustomFieldDef[]; onSaved: (name: string) => void }) {
  const f = useForm(schema, { name: '' });
  return (
    <form noValidate className="grid gap-4" onSubmit={f.submit(async (v) => { await api(path('/segments'), { body: { name: v.name, filter: condition } }); onSaved(v.name); })}>
      <FormField label="Segment name" placeholder="e.g. Interested CTOs in India" value={f.values.name!} onChange={f.set('name')} onBlur={f.blur('name')} error={f.err('name')} autoFocus />
      <p className="rounded-lg bg-canvas p-3 text-sm text-ink-2"><span className="font-medium text-ink">Matches: </span>{describe(condition, customFields)}</p>
      <p className="text-xs text-ink-3">A segment updates itself: leads join and leave as their details change.</p>
      {f.formError && <p role="alert" className="text-sm text-danger">{f.formError}</p>}
      <div className="flex justify-end"><Button type="submit" disabled={f.submitting}>{f.submitting ? 'Saving…' : 'Save segment'}</Button></div>
    </form>
  );
}

export function SaveSegmentDialog({ open, onClose, path, condition, customFields, onSaved }: { open: boolean; onClose: () => void; path: (p: string) => string; condition: Condition | null; customFields: CustomFieldDef[]; onSaved: (name: string) => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Save as segment" description="Keep this filter so you can come back to it, and use it as a campaign audience.">
      {open && <Form path={path} condition={condition} customFields={customFields} onSaved={onSaved} />}
    </Dialog>
  );
}
