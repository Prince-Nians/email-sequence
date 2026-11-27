import { IMPORT_TARGETS } from '@niansmail/shared';

export type Target = (typeof IMPORT_TARGETS)[number] | `custom.${string}` | 'ignore';

export const TARGET_LABELS: Record<(typeof IMPORT_TARGETS)[number], string> = {
  email: 'Email', firstName: 'First name', lastName: 'Last name', company: 'Company', jobTitle: 'Job title', phone: 'Phone', website: 'Website',
  linkedinUrl: 'LinkedIn URL', country: 'Country', location: 'Location', industry: 'Industry', companySize: 'Company size', source: 'Source', status: 'Status', tags: 'Tags',
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const SYNONYMS: Record<string, (typeof IMPORT_TARGETS)[number]> = {
  email: 'email', emailaddress: 'email', mail: 'email', workemail: 'email', businessemail: 'email',
  firstname: 'firstName', first: 'firstName', givenname: 'firstName', fname: 'firstName',
  lastname: 'lastName', last: 'lastName', surname: 'lastName', familyname: 'lastName', lname: 'lastName',
  company: 'company', companyname: 'company', organization: 'company', organisation: 'company', account: 'company', employer: 'company',
  jobtitle: 'jobTitle', title: 'jobTitle', position: 'jobTitle', role: 'jobTitle',
  phone: 'phone', phonenumber: 'phone', mobile: 'phone', telephone: 'phone', tel: 'phone',
  website: 'website', url: 'website', domain: 'website', companywebsite: 'website', site: 'website',
  linkedin: 'linkedinUrl', linkedinurl: 'linkedinUrl', linkedinprofile: 'linkedinUrl', personlinkedinurl: 'linkedinUrl',
  country: 'country', location: 'location', city: 'location', industry: 'industry', sector: 'industry',
  companysize: 'companySize', size: 'companySize', employees: 'companySize', employeecount: 'companySize',
  source: 'source', leadsource: 'source', status: 'status', leadstatus: 'status', tags: 'tags', tag: 'tags', labels: 'tags',
};

/** Suggests a target for each CSV column. Each target is suggested once; the user can change everything. */
export function suggestMapping(headers: string[], customKeys: { key: string; label: string }[]): Record<string, Target> {
  const used = new Set<string>();
  const out: Record<string, Target> = {};
  for (const h of headers) {
    const n = norm(h);
    let t: Target | undefined = SYNONYMS[n];
    if (!t) { const c = customKeys.find((k) => norm(k.key) === n || norm(k.label) === n); if (c) t = `custom.${c.key}`; }
    if (t && !used.has(t)) { out[h] = t; used.add(t); } else out[h] = 'ignore';
  }
  return out;
}

/** Applies a mapping to one parsed CSV row. Empty cells are omitted so they never blank out existing data. */
export function mapRow(row: Record<string, string | undefined>, mapping: Record<string, Target>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [col, target] of Object.entries(mapping)) {
    if (target === 'ignore') continue;
    const v = (row[col] ?? '').toString().trim();
    if (v) out[target] = v;
  }
  return out;
}

/** Slug for a new custom field key made from a CSV header. */
export function keyFromHeader(h: string): string {
  const k = h.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^[^a-z]+/, '');
  return (k || 'field').slice(0, 40);
}

export type InferredType = 'text' | 'number' | 'boolean';

/**
 * Type for a custom field created from a CSV column. Only upgrades from text when every filled cell fits,
 * so one stray value never breaks the import. Leading zeros (ZIP codes, IDs) and very long digit runs stay text.
 */
export function inferFieldType(values: string[]): InferredType {
  const filled = values.map((v) => v.trim()).filter(Boolean);
  if (filled.length === 0) return 'text';
  if (filled.every((v) => /^(true|false)$/i.test(v))) return 'boolean';
  if (filled.every((v) => /^-?(0|[1-9]\d{0,14})(\.\d{1,10})?$/.test(v))) return 'number';
  return 'text';
}
