import { z } from 'zod';
import { CONTROL_CHARS_MESSAGE, emailSchema, noControlChars } from './auth';
import type { FieldType, Operator } from './conditions';

export const LEAD_STATUSES = ['new', 'contacted', 'replied', 'interested', 'not_interested', 'bounced', 'unsubscribed', 'do_not_contact'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const STATUS_LABELS: Record<LeadStatus, string> = {
  new: 'New', contacted: 'Contacted', replied: 'Replied', interested: 'Interested', not_interested: 'Not interested',
  bounced: 'Bounced', unsubscribed: 'Unsubscribed', do_not_contact: 'Do not contact',
};

// ---- Filter field catalog: the whitelist shared by the API compiler and the web filter builder ----

export type FilterKind = 'text' | 'enum' | 'date' | 'tags' | 'lists' | 'owner';
export interface FilterField { key: string; label: string; kind: FilterKind; column: string }

export const FILTER_FIELDS: readonly FilterField[] = [
  { key: 'email', label: 'Email', kind: 'text', column: 'email' },
  { key: 'firstName', label: 'First name', kind: 'text', column: 'first_name' },
  { key: 'lastName', label: 'Last name', kind: 'text', column: 'last_name' },
  { key: 'company', label: 'Company', kind: 'text', column: 'company' },
  { key: 'jobTitle', label: 'Job title', kind: 'text', column: 'job_title' },
  { key: 'industry', label: 'Industry', kind: 'text', column: 'industry' },
  { key: 'companySize', label: 'Company size', kind: 'text', column: 'company_size' },
  { key: 'country', label: 'Country', kind: 'text', column: 'country' },
  { key: 'location', label: 'Location', kind: 'text', column: 'location' },
  { key: 'website', label: 'Website', kind: 'text', column: 'website' },
  { key: 'linkedinUrl', label: 'LinkedIn URL', kind: 'text', column: 'linkedin_url' },
  { key: 'phone', label: 'Phone', kind: 'text', column: 'phone' },
  { key: 'source', label: 'Source', kind: 'text', column: 'source' },
  { key: 'status', label: 'Status', kind: 'enum', column: 'status' },
  { key: 'owner', label: 'Owner', kind: 'owner', column: 'owner_id' },
  { key: 'tags', label: 'Tags', kind: 'tags', column: '' },
  { key: 'lists', label: 'Lists', kind: 'lists', column: '' },
  { key: 'createdAt', label: 'Created', kind: 'date', column: 'created_at' },
  { key: 'lastActivityAt', label: 'Last activity', kind: 'date', column: 'last_activity_at' },
];

const TEXT_OPS: Operator[] = ['equals', 'not_equals', 'contains', 'not_contains', 'starts_with', 'ends_with', 'is_empty', 'is_not_empty', 'in', 'not_in'];
/** Operators that make sense for each kind of field. The API rejects anything else. */
export const OPERATORS_BY_KIND: Record<FilterKind | `custom_${FieldType}`, Operator[]> = {
  text: TEXT_OPS,
  enum: ['equals', 'not_equals', 'in', 'not_in'],
  owner: ['equals', 'not_equals', 'is_empty', 'is_not_empty'],
  date: ['gt', 'lt', 'is_empty', 'is_not_empty'],
  tags: ['contains', 'not_contains', 'in', 'not_in', 'is_empty', 'is_not_empty'],
  lists: ['contains', 'not_contains', 'in', 'not_in', 'is_empty', 'is_not_empty'],
  custom_text: TEXT_OPS,
  custom_number: ['equals', 'not_equals', 'gt', 'lt', 'is_empty', 'is_not_empty', 'in', 'not_in'],
  custom_date: ['gt', 'lt', 'is_empty', 'is_not_empty'],
  custom_boolean: ['equals', 'not_equals', 'is_empty', 'is_not_empty'],
};
export const OPERATOR_LABELS: Record<Operator, string> = {
  equals: 'is', not_equals: 'is not', contains: 'contains', not_contains: 'does not contain', starts_with: 'starts with', ends_with: 'ends with',
  gt: 'is after / above', lt: 'is before / below', is_empty: 'is empty', is_not_empty: 'is not empty', in: 'is any of', not_in: 'is none of',
};
export const VALUELESS_OPERATORS: readonly Operator[] = ['is_empty', 'is_not_empty'];

export const CUSTOM_KEY = /^[a-z][a-z0-9_]{0,39}$/;

// ---- Lead data ----

const text = (max: number) => z.string().trim().max(max, `Use ${max} characters or fewer.`).regex(noControlChars, CONTROL_CHARS_MESSAGE);
const optText = (max: number) => text(max).nullish().transform((v) => (v ? v : null));

const url = (label: string) => optText(300).refine((v) => v === null || /^(https?:\/\/)?[^\s/$.?#][^\s]*$/i.test(v), `Enter a valid ${label}.`);

export const leadFieldsSchema = z.object({
  firstName: optText(100), lastName: optText(100), company: optText(150), jobTitle: optText(150), phone: optText(40),
  website: url('website'), linkedinUrl: url('LinkedIn URL'), country: optText(80), location: optText(120), industry: optText(100),
  companySize: optText(40), source: optText(100),
});
export const statusSchema = z.enum(LEAD_STATUSES);
export const customValuesSchema = z.record(z.string().regex(CUSTOM_KEY), z.union([z.string().max(500), z.number(), z.boolean(), z.null()])).default({});

export const createLeadSchema = leadFieldsSchema.partial().extend({
  email: emailSchema,
  status: statusSchema.default('new'),
  ownerId: z.string().uuid().nullish(),
  custom: customValuesSchema.optional(),
  tags: z.array(text(60)).max(50).optional(),
});
export const updateLeadSchema = leadFieldsSchema.partial().extend({
  email: emailSchema.optional(),
  status: statusSchema.optional(),
  ownerId: z.string().uuid().nullish(),
  custom: customValuesSchema.optional(),
});

export const tagNameSchema = text(60).pipe(z.string().min(1, 'Enter a tag name.'));
export const noteSchema = z.object({ body: z.string().trim().min(1, 'Write a note first.').max(5000, 'Use 5,000 characters or fewer.') });
export const listNameSchema = text(80).pipe(z.string().min(1, 'Enter a list name.'));
export const customFieldSchema = z.object({
  key: z.string().regex(CUSTOM_KEY, 'Use lowercase letters, numbers and underscores, starting with a letter.'),
  label: text(60).pipe(z.string().min(1, 'Enter a label.')),
  type: z.enum(['text', 'number', 'date', 'boolean']).default('text'),
});

/** Selection for bulk actions: explicit ids, or "everything matching this filter". */
export const selectionSchema = z.union([
  z.object({ ids: z.array(z.string().uuid()).min(1).max(1000) }),
  z.object({ all: z.literal(true), filter: z.unknown().optional(), q: z.string().max(200).optional(), listId: z.string().uuid().optional() }),
]);
export const bulkActionSchema = z.object({
  selection: selectionSchema,
  action: z.discriminatedUnion('type', [
    z.object({ type: z.literal('add_tags'), tags: z.array(tagNameSchema).min(1).max(20) }),
    z.object({ type: z.literal('remove_tags'), tags: z.array(tagNameSchema).min(1).max(20) }),
    z.object({ type: z.literal('set_status'), status: statusSchema }),
    z.object({ type: z.literal('assign_owner'), ownerId: z.string().uuid().nullable() }),
    z.object({ type: z.literal('add_to_list'), listId: z.string().uuid() }),
    z.object({ type: z.literal('remove_from_list'), listId: z.string().uuid() }),
    z.object({ type: z.literal('delete') }),
  ]),
});
export const mergeSchema = z.object({ primaryId: z.string().uuid(), duplicateIds: z.array(z.string().uuid()).min(1).max(20) });
export const segmentSchema = z.object({ name: text(80).pipe(z.string().min(1, 'Enter a segment name.')), filter: z.unknown() });

// ---- Import ----

export const IMPORT_TARGETS = ['email', 'firstName', 'lastName', 'company', 'jobTitle', 'phone', 'website', 'linkedinUrl', 'country', 'location', 'industry', 'companySize', 'source', 'status', 'tags'] as const;
export const MAX_IMPORT_ROWS = 100_000;
export const MAX_BATCH_ROWS = 500;
export const importOptionsSchema = z.object({
  filename: text(200).pipe(z.string().min(1)),
  totalRows: z.number().int().min(1).max(MAX_IMPORT_ROWS, `Import up to ${MAX_IMPORT_ROWS.toLocaleString('en-US')} rows at a time.`),
  /** skip existing leads, fill only their empty fields (default), or overwrite with the file's values */
  duplicates: z.enum(['skip', 'fill_empty', 'overwrite']).default('fill_empty'),
  listId: z.string().uuid().optional(),
  tags: z.array(tagNameSchema).max(20).default([]),
  source: optText(100).optional(),
});
export const importRowSchema = z.record(z.string().max(60), z.string().max(1000).nullish());
export const importBatchSchema = z.object({ batchIndex: z.number().int().min(0), rows: z.array(importRowSchema).min(1).max(MAX_BATCH_ROWS) });

/** The record shape the condition evaluator expects for a lead. Used by tests now and by the workflow engine later. */
export interface LeadDto {
  id: string; email: string; firstName: string | null; lastName: string | null; company: string | null; jobTitle: string | null; phone: string | null;
  website: string | null; linkedinUrl: string | null; country: string | null; location: string | null; industry: string | null; companySize: string | null;
  status: LeadStatus; source: string | null; ownerId: string | null; custom: Record<string, string | number | boolean | null>; tags: string[];
  lists?: string[]; lastActivityAt: string | null; createdAt: string; updatedAt: string;
}
export function leadToRecord(l: LeadDto): Record<string, unknown> {
  const { ownerId, ...rest } = l;
  return { ...rest, owner: ownerId, lists: l.lists ?? [] };
}
export function displayName(l: Pick<LeadDto, 'firstName' | 'lastName' | 'email'>): string {
  return [l.firstName, l.lastName].filter(Boolean).join(' ') || l.email;
}
