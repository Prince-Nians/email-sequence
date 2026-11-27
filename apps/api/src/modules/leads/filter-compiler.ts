import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CUSTOM_KEY, FILTER_FIELDS, LEAD_STATUSES, OPERATORS_BY_KIND, VALUELESS_OPERATORS, parseCondition,
  type Condition, type FieldType, type FilterKind, type Operator, type Rule,
} from '@niansmail/shared';

const S = Prisma.sql;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_VALUE_LEN = 200;
const MAX_LIST = 100;

export interface CompileContext { customTypes: Record<string, FieldType> }

const fail = (message: string) => new BadRequestException(`The filter is not valid: ${message}`);

/**
 * Turns a validated filter into a SQL fragment over the alias `l` (leads). Everything user-supplied is a bound
 * parameter; column names come from the shared catalog, never from the request. Every leaf is null-safe
 * (COALESCE) so that NOT(...) behaves exactly like the in-memory evaluator in @niansmail/shared.
 * Parity with that evaluator is enforced by filter-compiler.test.ts.
 */
export function compileFilter(input: unknown, ctx: CompileContext): Prisma.Sql | null {
  if (input === null || input === undefined) return null;
  let condition: Condition;
  try {
    condition = parseCondition(input);
  } catch (e) {
    const issues = (e as { issues?: { message: string }[] }).issues;
    throw fail(issues?.[0]?.message ?? (e as Error).message);
  }
  return node(condition, ctx);
}

function node(c: Condition, ctx: CompileContext): Prisma.Sql {
  if (c.type === 'rule') return rule(c, ctx);
  const parts = c.children.map((ch) => node(ch, ctx));
  if (c.op === 'NOT') return S`(NOT ${parts[0]!})`;
  if (parts.length === 0) return c.op === 'AND' ? S`TRUE` : S`FALSE`;
  return S`(${Prisma.join(parts, c.op === 'AND' ? ' AND ' : ' OR ')})`;
}

/** `raw` is the stored text of a custom field: "empty" means nothing is stored, even if a stored value does not parse as its type. */
type Resolved =
  | { kind: 'text'; expr: Prisma.Sql; raw?: Prisma.Sql }
  | { kind: 'date'; expr: Prisma.Sql; raw?: Prisma.Sql }
  | { kind: 'number'; expr: Prisma.Sql; raw?: Prisma.Sql }
  | { kind: 'boolean'; expr: Prisma.Sql; raw?: Prisma.Sql }
  | { kind: 'tags' }
  | { kind: 'lists' };

function resolve(r: Rule, ctx: CompileContext): { resolved: Resolved; opsKey: FilterKind | `custom_${FieldType}` } {
  if (r.field.startsWith('custom.')) {
    const key = r.field.slice('custom.'.length);
    const type = CUSTOM_KEY.test(key) ? ctx.customTypes[key] : undefined;
    if (!type) throw fail(`unknown custom field "${key}"`);
    const raw = S`(l.custom_fields ->> ${key})`;
    const opsKey = `custom_${type}` as const;
    if (type === 'number') return { resolved: { kind: 'number', expr: S`nm_safe_numeric(${raw})`, raw }, opsKey };
    if (type === 'date') return { resolved: { kind: 'date', expr: S`nm_safe_timestamptz(${raw})`, raw }, opsKey };
    if (type === 'boolean') return { resolved: { kind: 'boolean', expr: S`(CASE lower(${raw}) WHEN 'true' THEN TRUE WHEN 'false' THEN FALSE END)`, raw }, opsKey };
    return { resolved: { kind: 'text', expr: raw }, opsKey };
  }
  const f = FILTER_FIELDS.find((x) => x.key === r.field);
  if (!f) throw fail(`unknown field "${r.field}"`);
  const col = Prisma.raw(`l.${f.column}`); // from the catalog, not the request
  switch (f.kind) {
    case 'text': return { resolved: { kind: 'text', expr: col }, opsKey: 'text' };
    case 'enum': return { resolved: { kind: 'text', expr: S`${col}::text` }, opsKey: 'enum' };
    case 'owner': return { resolved: { kind: 'text', expr: S`${col}::text` }, opsKey: 'owner' };
    case 'date': return { resolved: { kind: 'date', expr: col }, opsKey: 'date' };
    case 'tags': return { resolved: { kind: 'tags' }, opsKey: 'tags' };
    case 'lists': return { resolved: { kind: 'lists' }, opsKey: 'lists' };
  }
}

const scalar = (v: unknown, label: string): string => {
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (typeof v !== 'string' || v.length > MAX_VALUE_LEN) throw fail(`${label} needs a text value of ${MAX_VALUE_LEN} characters or fewer`);
  return v;
};
const list = (v: unknown, label: string): string[] => {
  if (!Array.isArray(v) || v.length === 0 || v.length > MAX_LIST) throw fail(`${label} needs a list of 1 to ${MAX_LIST} values`);
  return v.map((x) => scalar(x, label));
};
const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&');
const ESCAPE = S` ESCAPE '\\'`;

function rule(r: Rule, ctx: CompileContext): Prisma.Sql {
  const { resolved, opsKey } = resolve(r, ctx);
  const op = r.operator as Operator;
  if (!OPERATORS_BY_KIND[opsKey].includes(op)) throw fail(`"${op}" cannot be used with ${r.field}`);
  const valueless = VALUELESS_OPERATORS.includes(op);

  if (resolved.kind === 'tags' || resolved.kind === 'lists') return membership(resolved.kind, op, r.value, valueless);
  const E = resolved.expr;

  const R = resolved.raw ?? (resolved.kind === 'text' ? E : null);
  if (op === 'is_empty') return R ? S`(${R} IS NULL OR ${R} = '')` : S`(${E} IS NULL)`;
  if (op === 'is_not_empty') return R ? S`(${R} IS NOT NULL AND ${R} <> '')` : S`(${E} IS NOT NULL)`;

  switch (resolved.kind) {
    case 'text': return textLeaf(E, op, r);
    case 'number': return numberLeaf(E, op, r);
    case 'date': return dateLeaf(E, op, r);
    case 'boolean': {
      const v = scalar(r.value, r.field).toLowerCase();
      if (v !== 'true' && v !== 'false') throw fail(`${r.field} needs true or false`);
      const eq = S`COALESCE(${E} = ${v === 'true'}, FALSE)`;
      return op === 'equals' ? eq : S`(NOT ${eq})`;
    }
  }
}

function textLeaf(E: Prisma.Sql, op: Operator, r: Rule): Prisma.Sql {
  switch (op) {
    case 'equals': return S`COALESCE(lower(${E}) = lower(${scalar(r.value, r.field)}::text), FALSE)`;
    case 'not_equals': return S`(NOT COALESCE(lower(${E}) = lower(${scalar(r.value, r.field)}::text), FALSE))`;
    case 'contains': return S`COALESCE(${E} ILIKE ${'%' + escapeLike(scalar(r.value, r.field)) + '%'}::text${ESCAPE}, FALSE)`;
    case 'not_contains': return S`(NOT COALESCE(${E} ILIKE ${'%' + escapeLike(scalar(r.value, r.field)) + '%'}::text${ESCAPE}, FALSE))`;
    case 'starts_with': return S`COALESCE(${E} ILIKE ${escapeLike(scalar(r.value, r.field)) + '%'}::text${ESCAPE}, FALSE)`;
    case 'ends_with': return S`COALESCE(${E} ILIKE ${'%' + escapeLike(scalar(r.value, r.field))}::text${ESCAPE}, FALSE)`;
    case 'in': return S`COALESCE(lower(${E}) = ANY(${list(r.value, r.field).map((x) => x.toLowerCase())}::text[]), FALSE)`;
    case 'not_in': return S`(NOT COALESCE(lower(${E}) = ANY(${list(r.value, r.field).map((x) => x.toLowerCase())}::text[]), FALSE))`;
    default: throw fail(`"${op}" cannot be used with ${r.field}`);
  }
}

function numberLeaf(E: Prisma.Sql, op: Operator, r: Rule): Prisma.Sql {
  const num = (v: unknown) => { const n = Number(scalar(v, r.field)); if (!Number.isFinite(n)) throw fail(`${r.field} needs a number`); return n; };
  switch (op) {
    case 'equals': return S`COALESCE(${E} = ${num(r.value)}::numeric, FALSE)`;
    case 'not_equals': return S`(NOT COALESCE(${E} = ${num(r.value)}::numeric, FALSE))`;
    case 'gt': return S`COALESCE(${E} > ${num(r.value)}::numeric, FALSE)`;
    case 'lt': return S`COALESCE(${E} < ${num(r.value)}::numeric, FALSE)`;
    case 'in': return S`COALESCE(${E} = ANY(${list(r.value, r.field).map(num)}::numeric[]), FALSE)`;
    case 'not_in': return S`(NOT COALESCE(${E} = ANY(${list(r.value, r.field).map(num)}::numeric[]), FALSE))`;
    default: throw fail(`"${op}" cannot be used with ${r.field}`);
  }
}

function dateLeaf(E: Prisma.Sql, op: Operator, r: Rule): Prisma.Sql {
  const raw = scalar(r.value, r.field);
  const t = /^\d{4}-\d{2}-\d{2}/.test(raw) ? Date.parse(raw) : NaN;
  if (Number.isNaN(t)) throw fail(`${r.field} needs a date like 2026-03-01`);
  const iso = new Date(t).toISOString();
  if (op === 'gt') return S`COALESCE(${E} > ${iso}::timestamptz, FALSE)`;
  if (op === 'lt') return S`COALESCE(${E} < ${iso}::timestamptz, FALSE)`;
  throw fail(`"${op}" cannot be used with ${r.field}`);
}

function membership(kind: 'tags' | 'lists', op: Operator, value: unknown, valueless: boolean): Prisma.Sql {
  const any = kind === 'tags'
    ? S`EXISTS (SELECT 1 FROM lead_tags lt WHERE lt.lead_id = l.id)`
    : S`EXISTS (SELECT 1 FROM list_leads ll WHERE ll.lead_id = l.id)`;
  if (op === 'is_empty') return S`(NOT ${any})`;
  if (op === 'is_not_empty') return any;
  if (valueless) return any;
  const names = (op === 'in' || op === 'not_in' ? list(value, kind) : [scalar(value, kind)]).map((x) => x.toLowerCase());
  let positive: Prisma.Sql;
  if (kind === 'tags') {
    positive = S`EXISTS (SELECT 1 FROM lead_tags lt JOIN tags t ON t.id = lt.tag_id WHERE lt.lead_id = l.id AND lower(t.name) = ANY(${names}::text[]))`;
  } else {
    if (names.some((n) => !UUID.test(n))) throw fail('lists are identified by id');
    positive = S`EXISTS (SELECT 1 FROM list_leads ll WHERE ll.lead_id = l.id AND ll.list_id::text = ANY(${names}::text[]))`;
  }
  return op === 'not_contains' || op === 'not_in' ? S`(NOT ${positive})` : positive;
}

export { LEAD_STATUSES };
