import { STATUS_LABELS, displayName, type LeadDto, type LeadStatus } from '@niansmail/shared';

/** Fixed locale and zone so server and browser render the same text (no hydration mismatches). */
export const fmtDate = (iso: string | Date | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
export const fmtDateTime = (iso: string | Date) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC';

export const STATUS_TONE: Record<LeadStatus, 'neutral' | 'info' | 'ok' | 'warn' | 'danger' | 'brand'> = {
  new: 'neutral', contacted: 'info', replied: 'brand', interested: 'ok', not_interested: 'warn', bounced: 'danger', unsubscribed: 'danger', do_not_contact: 'danger',
};
export const statusLabel = (s: LeadStatus) => STATUS_LABELS[s];
export { displayName };
export type { LeadDto };

/** "jobTitle" -> "job title", "custom.annual_revenue" -> "annual revenue". */
const fieldName = (f: string) => (f.startsWith('custom.') ? f.slice(7).replace(/_/g, ' ') : f.replace(/([A-Z])/g, ' $1').toLowerCase());

export function describeActivity(a: { type: string; data: unknown }): string {
  const d = (a.data ?? {}) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v.join(', ') : '');
  switch (a.type) {
    case 'created': return 'Lead created';
    case 'restored': return 'Lead added again (restored)';
    case 'imported': return 'Imported from a CSV file';
    case 'status_changed': return d.from ? `Status changed from ${statusLabel(d.from as LeadStatus)} to ${statusLabel(d.to as LeadStatus)}` : `Status set to ${statusLabel(d.to as LeadStatus)}`;
    case 'updated': return `Updated ${Array.isArray(d.fields) && d.fields.length ? d.fields.map((f) => fieldName(String(f))).join(', ') : 'details'}`;
    case 'note_added': return 'Added a note';
    case 'tags_changed': return [list(d.added) && `Added tags: ${list(d.added)}`, list(d.removed) && `Removed tags: ${list(d.removed)}`].filter(Boolean).join('. ') || 'Changed tags';
    case 'merged': return `Merged duplicates: ${list(d.emails)}`;
    default: return a.type.replace(/_/g, ' ');
  }
}
