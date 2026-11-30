import type { LeadDto } from './leads';

/**
 * Message templates: text with `{{variable}}` or `{{variable|fallback}}` placeholders. The web editor warns with the
 * same rules and the server renders with them, so what a person previews is what is sent.
 *
 * A variable with no value and no fallback blocks sending (a "Hi ," email is worse than none). A fallback may be empty
 * (`{{company|}}`) when the sentence reads fine without it.
 */
export const TEMPLATE_VARIABLES = [
  'first_name', 'last_name', 'full_name', 'company', 'job_title', 'email', 'website', 'industry', 'country', 'location',
] as const;
export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];

export type TemplateLead = Partial<Pick<LeadDto, 'email' | 'firstName' | 'lastName' | 'company' | 'jobTitle' | 'website' | 'industry' | 'country' | 'location'>> & {
  custom?: Record<string, string | number | boolean | null | undefined>;
};

/** Used when a test email is previewed without choosing a real lead. */
export const SAMPLE_LEAD: Required<Omit<TemplateLead, 'custom'>> & { custom: Record<string, string> } = {
  email: 'alex.sample@example.com', firstName: 'Alex', lastName: 'Sample', company: 'Acme Co', jobTitle: 'Head of Growth',
  website: 'https://acme.example', industry: 'Software', country: 'United Kingdom', location: 'London', custom: {},
};

const PLACEHOLDER = /\{\{\s*([a-z_.]+)\s*(\|[^}]*)?\}\}/gi;

const clean = (v: unknown): string => (v === null || v === undefined ? '' : String(v)).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

/** The lead's value for a variable, or '' when there is none. Unknown names also return ''. */
export function leadVariable(lead: TemplateLead, name: string): string {
  const n = name.toLowerCase();
  if (n.startsWith('custom.')) return clean(lead.custom?.[n.slice(7)]);
  switch (n as TemplateVariable) {
    case 'first_name': return clean(lead.firstName);
    case 'last_name': return clean(lead.lastName);
    case 'full_name': return [clean(lead.firstName), clean(lead.lastName)].filter(Boolean).join(' ');
    case 'company': return clean(lead.company);
    case 'job_title': return clean(lead.jobTitle);
    case 'email': return clean(lead.email);
    case 'website': return clean(lead.website);
    case 'industry': return clean(lead.industry);
    case 'country': return clean(lead.country);
    case 'location': return clean(lead.location);
    default: return '';
  }
}

export const isKnownVariable = (name: string): boolean => /^custom\.[a-z0-9_]+$/i.test(name) || (TEMPLATE_VARIABLES as readonly string[]).includes(name.toLowerCase());

export interface TemplateProblems { missingFallback: string[]; unknown: string[] }

/** What is wrong with a template regardless of who it is sent to. Names are lower-cased and listed once. */
export function templateProblems(text: string): TemplateProblems {
  const missingFallback = new Set<string>();
  const unknown = new Set<string>();
  for (const m of text.matchAll(PLACEHOLDER)) {
    const name = m[1]!.toLowerCase();
    if (!isKnownVariable(name)) unknown.add(name);
    else if (m[2] === undefined) missingFallback.add(name);
  }
  return { missingFallback: [...missingFallback], unknown: [...unknown] };
}

export interface RenderResult {
  text: string;
  /** Variables that had no value for this lead and no fallback. A message with any of these must not be sent. */
  missing: string[];
  /** Variable names that do not exist. A message with any of these must not be sent. */
  unknown: string[];
}

export function renderTemplate(template: string, lead: TemplateLead): RenderResult {
  const missing = new Set<string>();
  const unknown = new Set<string>();
  const text = template.replace(PLACEHOLDER, (_all, rawName: string, fallback: string | undefined) => {
    const name = rawName.toLowerCase();
    if (!isKnownVariable(name)) { unknown.add(name); return ''; }
    const value = leadVariable(lead, name);
    if (value) return value;
    // A fallback is the author's own text, so its spacing is kept (" at your company"); only control characters are removed.
    if (fallback !== undefined) return fallback.slice(1).replace(/[\u0000-\u001f\u007f]+/g, ' ');
    missing.add(name);
    return '';
  });
  return { text, missing: [...missing], unknown: [...unknown] };
}

/** One line for a person, or null when the render is fine. */
export function describeRenderProblems(r: Pick<RenderResult, 'missing' | 'unknown'>): string | null {
  const parts: string[] = [];
  if (r.unknown.length) parts.push(`${r.unknown.map((n) => `{{${n}}}`).join(', ')} ${r.unknown.length === 1 ? 'is not a variable' : 'are not variables'} (try ${TEMPLATE_VARIABLES.slice(0, 4).join(', ')}…)`);
  if (r.missing.length) parts.push(`${r.missing.map((n) => `{{${n}}}`).join(', ')} ${r.missing.length === 1 ? 'has' : 'have'} no value for this lead and no fallback, like {{${r.missing[0]}|there}}`);
  return parts.length ? `${parts.join('; ')}.` : null;
}

/**
 * Text in [square brackets] is a prompt to the author ("[your name]"), not something that is filled in later. A message
 * that still has some would go out reading like a form letter, so the editor flags them. Short and plain on purpose: a
 * long bracketed passage is more likely to be real writing than a prompt.
 */
export function bracketPlaceholders(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(/\[([^\]\[\n]{2,60})\]/g)) found.add(m[0]);
  return [...found];
}
