import { displayName, type LeadDto } from '@niansmail/shared';
import { fmtDate, statusLabel } from './format';

/** What the API can sort the list by. */
export type SortKey = 'createdAt' | 'lastActivity' | 'name' | 'company' | 'email';

export interface ColumnCtx { members: { userId: string; name: string; email: string }[] }
export interface CustomDef { key: string; label: string; type: 'text' | 'number' | 'date' | 'boolean' }

export interface LeadColumn {
  id: string;
  label: string;
  /** Which lead fields the column shows, so a test can check that no field is left out. */
  fields: (keyof LeadDto)[];
  /** How the cell is drawn. */
  kind: 'name' | 'text' | 'link' | 'status' | 'tags';
  sort?: SortKey;
  /** The cell as plain text (also used for the tooltip and for the empty check). */
  text: (l: LeadDto, ctx: ColumnCtx) => string;
}

const plain = (f: 'jobTitle' | 'phone' | 'country' | 'location' | 'industry' | 'companySize' | 'source' | 'company' | 'email') => (l: LeadDto) => l[f] ?? '';

/** Every lead field the list returns, in the order a person reads them. Custom fields follow (see customColumns), then the dates. */
export const BASE_COLUMNS: LeadColumn[] = [
  { id: 'name', label: 'Name', fields: ['firstName', 'lastName'], kind: 'name', sort: 'name', text: (l) => displayName(l) },
  { id: 'email', label: 'Email', fields: ['email'], kind: 'text', sort: 'email', text: plain('email') },
  { id: 'company', label: 'Company', fields: ['company'], kind: 'text', sort: 'company', text: plain('company') },
  { id: 'jobTitle', label: 'Job title', fields: ['jobTitle'], kind: 'text', text: plain('jobTitle') },
  { id: 'phone', label: 'Phone', fields: ['phone'], kind: 'text', text: plain('phone') },
  { id: 'website', label: 'Website', fields: ['website'], kind: 'link', text: (l) => l.website ?? '' },
  { id: 'linkedinUrl', label: 'LinkedIn', fields: ['linkedinUrl'], kind: 'link', text: (l) => l.linkedinUrl ?? '' },
  { id: 'country', label: 'Country', fields: ['country'], kind: 'text', text: plain('country') },
  { id: 'location', label: 'Location', fields: ['location'], kind: 'text', text: plain('location') },
  { id: 'industry', label: 'Industry', fields: ['industry'], kind: 'text', text: plain('industry') },
  { id: 'companySize', label: 'Company size', fields: ['companySize'], kind: 'text', text: plain('companySize') },
  { id: 'status', label: 'Status', fields: ['status'], kind: 'status', text: (l) => statusLabel(l.status) },
  { id: 'source', label: 'Source', fields: ['source'], kind: 'text', text: plain('source') },
  { id: 'owner', label: 'Owner', fields: ['ownerId'], kind: 'text', text: (l, c) => (l.ownerId ? c.members.find((m) => m.userId === l.ownerId)?.name ?? '' : '') },
  { id: 'tags', label: 'Tags', fields: ['tags'], kind: 'tags', text: (l) => l.tags.join(', ') },
];

const DATE_COLUMNS: LeadColumn[] = [
  { id: 'lastActivity', label: 'Last activity', fields: ['lastActivityAt'], kind: 'text', sort: 'lastActivity', text: (l) => fmtDate(l.lastActivityAt) },
  { id: 'createdAt', label: 'Added', fields: ['createdAt'], kind: 'text', sort: 'createdAt', text: (l) => fmtDate(l.createdAt) },
];

/** One column for each custom field the workspace has defined, shown from the lead's `custom` values. */
export function customColumns(defs: CustomDef[]): LeadColumn[] {
  return defs.map((d) => ({
    id: `custom.${d.key}`, label: d.label, fields: ['custom'], kind: 'text' as const,
    text: (l: LeadDto) => {
      const v = l.custom?.[d.key];
      if (v === null || v === undefined || v === '') return '';
      if (d.type === 'boolean') return v === true || v === 'true' ? 'Yes' : 'No';
      if (d.type === 'date') return fmtDate(String(v)) || String(v);
      return String(v);
    },
  }));
}

export const allColumns = (defs: CustomDef[]): LeadColumn[] => [...BASE_COLUMNS, ...customColumns(defs), ...DATE_COLUMNS];

/** The lead fields the list does not show as a column, and why: `id` and `updatedAt` are bookkeeping, `custom` is spread across its own columns, `lists` only comes with a single lead's profile. */
export const NOT_COLUMNS: (keyof LeadDto)[] = ['id', 'updatedAt', 'custom', 'lists'];

/**
 * A web address that is safe to put in a link. People type these in, so `javascript:` or `data:` values can be stored; anything
 * that is not an ordinary web address is shown as text, never linked. An address with no scheme gets https://.
 */
export function safeHref(raw: string | null | undefined): string | null {
  const v = (raw ?? '').trim();
  if (!v || /^\/\//.test(v)) return null;
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : /^[a-z][a-z0-9+.-]*:/i.test(v) ? '' : `https://${v}`;
  if (!candidate) return null;
  try {
    const u = new URL(candidate);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch { return null; }
}

/** A custom field's value that is an ordinary http(s) address (like a company's LinkedIn page), which is shown as a link. */
export const isWebAddress = (text: string): boolean => /^https?:\/\/\S+$/i.test(text) && safeHref(text) !== null;

/** The columns a person has hidden are remembered in this browser; everything is shown until they hide something. */
export const HIDDEN_KEY = 'niansmail.leads.hiddenColumns';
export function readHidden(raw: string | null): Set<string> {
  try {
    const v: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== 'name').slice(0, 100) : []);
  } catch { return new Set(); }
}
export const visibleColumns = (cols: LeadColumn[], hidden: Set<string>): LeadColumn[] => cols.filter((c) => c.id === 'name' || !hidden.has(c.id));
