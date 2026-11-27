import { z } from 'zod';

/**
 * Condition / filter DSL shared by lead filters, segments, enrolment rules and workflow
 * condition nodes. The backend is authoritative; the UI only edits this JSON.
 * Limits (depth, rule count) protect against expensive or hostile input.
 */
export const OPERATORS = [
  'equals',
  'not_equals',
  'contains',
  'not_contains',
  'starts_with',
  'ends_with',
  'gt',
  'lt',
  'is_empty',
  'is_not_empty',
  'in',
  'not_in',
] as const;
export type Operator = (typeof OPERATORS)[number];

export const MAX_DEPTH = 5;
export const MAX_RULES = 50;

export type Rule = { type: 'rule'; field: string; operator: Operator; value?: unknown };
export type Group = { type: 'group'; op: 'AND' | 'OR' | 'NOT'; children: Condition[] };
export type Condition = Rule | Group;

const ruleSchema = z.object({
  type: z.literal('rule'),
  field: z.string().min(1).max(100),
  operator: z.enum(OPERATORS),
  value: z.unknown().optional(),
});

export const conditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    ruleSchema,
    z.object({
      type: z.literal('group'),
      op: z.enum(['AND', 'OR', 'NOT']),
      children: z.array(conditionSchema).max(MAX_RULES),
    }),
  ]),
) as z.ZodType<Condition>;

export function measure(c: Condition, depth = 1): { depth: number; rules: number } {
  if (c.type === 'rule') return { depth, rules: 1 };
  return c.children.reduce(
    (acc, ch) => {
      const m = measure(ch, depth + 1);
      return { depth: Math.max(acc.depth, m.depth), rules: acc.rules + m.rules };
    },
    { depth, rules: 0 },
  );
}

/** Validates shape and limits. Throws ZodError / Error on violation. */
export function parseCondition(input: unknown, allowedFields?: ReadonlySet<string>): Condition {
  const c = conditionSchema.parse(input);
  const m = measure(c);
  if (m.depth > MAX_DEPTH) throw new Error(`Condition nesting exceeds ${MAX_DEPTH}`);
  if (m.rules > MAX_RULES) throw new Error(`Condition has more than ${MAX_RULES} rules`);
  if (c.type === 'group' && c.op === 'NOT' && c.children.length !== 1)
    throw new Error('NOT groups take exactly one child');
  if (allowedFields) assertFields(c, allowedFields);
  return c;
}

function assertFields(c: Condition, allowed: ReadonlySet<string>): void {
  if (c.type === 'rule') {
    if (!allowed.has(c.field) && !c.field.startsWith('custom.'))
      throw new Error(`Unknown field: ${c.field}`);
    return;
  }
  c.children.forEach((ch) => assertFields(ch, allowed));
}

const isEmpty = (v: unknown) =>
  v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
const norm = (v: unknown) => (typeof v === 'string' ? v.toLowerCase() : v);

export type FieldType = 'text' | 'number' | 'date' | 'boolean';
/** Optional typing for fields that are not plain text (custom fields, timestamps). Plain text is the default. */
export interface EvalOptions { fieldTypes?: Record<string, FieldType> }

const NUMERIC = /^-?\d+(\.\d+)?$/;
const toNumber = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' && NUMERIC.test(v.trim()) ? Number(v) : NaN);
const toTime = (v: unknown): number => (v instanceof Date ? v.getTime() : typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? Date.parse(v) : NaN);
const toBool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : typeof v === 'string' && /^(true|false)$/i.test(v) ? v.toLowerCase() === 'true' : undefined);

export function getField(record: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, key) => {
    if (acc && typeof acc === 'object') return (acc as Record<string, unknown>)[key];
    return undefined;
  }, record);
}

/** Compare two values as the declared type; returns a comparable pair or null when either side is not valid for the type. */
function typed(type: FieldType | undefined, actual: unknown, expected: unknown): [number | boolean, number | boolean] | null {
  if (type === 'number') { const a = toNumber(actual), b = toNumber(expected); return Number.isNaN(a) || Number.isNaN(b) ? null : [a, b]; }
  if (type === 'date') { const a = toTime(actual), b = toTime(expected); return Number.isNaN(a) || Number.isNaN(b) ? null : [a, b]; }
  if (type === 'boolean') { const a = toBool(actual), b = toBool(expected); return a === undefined || b === undefined ? null : [a, b]; }
  return null;
}

function evalRule(r: Rule, record: Record<string, unknown>, o: EvalOptions): boolean {
  const actual = getField(record, r.field);
  const expected = r.value;
  const type = o.fieldTypes?.[r.field];
  const eq = (): boolean => {
    const t = typed(type, actual, expected);
    return t ? t[0] === t[1] : type && type !== 'text' ? false : norm(actual) === norm(expected);
  };
  const inList = (): boolean => {
    if (!Array.isArray(expected)) return false;
    if (Array.isArray(actual)) return actual.some((a) => expected.map(norm).includes(norm(a)));
    if (type && type !== 'text') return expected.some((e) => { const t = typed(type, actual, e); return t ? t[0] === t[1] : false; });
    return expected.map(norm).includes(norm(actual));
  };
  switch (r.operator) {
    case 'is_empty':
      return isEmpty(actual);
    case 'is_not_empty':
      return !isEmpty(actual);
    case 'equals':
      return eq();
    case 'not_equals':
      return !eq();
    case 'contains':
      return Array.isArray(actual)
        ? actual.map(norm).includes(norm(expected))
        : typeof actual === 'string' && String(norm(actual)).includes(String(norm(expected)));
    case 'not_contains':
      return !evalRule({ ...r, operator: 'contains' }, record, o);
    case 'starts_with':
      return typeof actual === 'string' && String(norm(actual)).startsWith(String(norm(expected)));
    case 'ends_with':
      return typeof actual === 'string' && String(norm(actual)).endsWith(String(norm(expected)));
    case 'gt': {
      const t = typed(type ?? 'number', actual, expected);
      return t !== null && (t[0] as number) > (t[1] as number);
    }
    case 'lt': {
      const t = typed(type ?? 'number', actual, expected);
      return t !== null && (t[0] as number) < (t[1] as number);
    }
    case 'in':
      return inList();
    case 'not_in':
      return !inList();
  }
}

/** In-memory evaluator (workflow engine). The SQL compiler in the API must give identical answers (see its parity tests). */
export function evaluate(c: Condition, record: Record<string, unknown>, options: EvalOptions = {}): boolean {
  if (c.type === 'rule') return evalRule(c, record, options);
  switch (c.op) {
    case 'AND':
      return c.children.every((ch) => evaluate(ch, record, options));
    case 'OR':
      return c.children.some((ch) => evaluate(ch, record, options));
    case 'NOT':
      return !evaluate(c.children[0] as Condition, record, options);
  }
}
