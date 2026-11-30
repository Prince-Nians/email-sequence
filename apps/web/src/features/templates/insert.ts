/** Variables offered as one-click chips, each inserted with a sensible fallback so it can never block a send. */
export const VARIABLE_CHIPS: { label: string; text: string }[] = [
  { label: 'First name', text: '{{first_name|there}}' },
  { label: 'Last name', text: '{{last_name|}}' },
  { label: 'Company', text: '{{company|your company}}' },
  { label: 'Job title', text: '{{job_title|}}' },
  { label: 'Industry', text: '{{industry|your industry}}' },
];

/** Puts `insert` where the cursor (or selection) is, and says where the cursor should land afterwards. */
export function insertText(value: string, start: number, end: number, insert: string): { value: string; cursor: number } {
  const s = Math.max(0, Math.min(start, value.length));
  const e = Math.max(s, Math.min(end, value.length));
  return { value: value.slice(0, s) + insert + value.slice(e), cursor: s + insert.length };
}
