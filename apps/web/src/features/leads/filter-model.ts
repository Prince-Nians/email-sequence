import { FILTER_FIELDS, OPERATORS_BY_KIND, VALUELESS_OPERATORS, type Condition, type FieldType, type Operator } from '@niansmail/shared';

/**
 * The filter builder edits this UI model (with ids for React and a "none of" group), and sends the shared Condition
 * JSON to the API. The server validates and evaluates it; the UI never filters data itself.
 */
export type UiRule = { id: string; type: 'rule'; field: string; operator: Operator; value: unknown };
export type UiGroup = { id: string; type: 'group'; mode: 'all' | 'any' | 'none'; children: UiNode[] };
export type UiNode = UiRule | UiGroup;

export const MAX_UI_DEPTH = 3;
let n = 0;
export const uid = () => `n${(n++).toString(36)}`;
export const emptyGroup = (): UiGroup => ({ id: uid(), type: 'group', mode: 'all', children: [] });
export const newRule = (field = 'company'): UiRule => ({ id: uid(), type: 'rule', field, operator: 'contains', value: '' });

export interface CustomFieldDef { key: string; label: string; type: FieldType }

export function fieldKind(field: string, custom: CustomFieldDef[]): keyof typeof OPERATORS_BY_KIND {
  if (field.startsWith('custom.')) return `custom_${custom.find((c) => c.key === field.slice(7))?.type ?? 'text'}` as keyof typeof OPERATORS_BY_KIND;
  return FILTER_FIELDS.find((f) => f.key === field)?.kind ?? 'text';
}

const isComplete = (r: UiRule) => VALUELESS_OPERATORS.includes(r.operator) || (Array.isArray(r.value) ? r.value.length > 0 : r.value !== '' && r.value !== null && r.value !== undefined);

/** Drops rules that are not filled in yet (so typing never triggers a 400) and empty groups. Returns null when nothing is left. */
export function toCondition(node: UiNode): Condition | null {
  if (node.type === 'rule') {
    if (!isComplete(node)) return null;
    const base = { type: 'rule' as const, field: node.field, operator: node.operator };
    return VALUELESS_OPERATORS.includes(node.operator) ? base : { ...base, value: node.value };
  }
  const kids = node.children.map(toCondition).filter((c): c is Condition => c !== null);
  if (kids.length === 0) return null;
  if (node.mode === 'all') return kids.length === 1 && node.id !== 'root' ? kids[0]! : { type: 'group', op: 'AND', children: kids };
  if (node.mode === 'any') return { type: 'group', op: 'OR', children: kids };
  return { type: 'group', op: 'NOT', children: [{ type: 'group', op: 'OR', children: kids }] };
}

/** Rebuilds the editable model from a saved filter (e.g. when editing a segment). */
export function fromCondition(c: Condition | null | undefined): UiGroup {
  const root = emptyGroup();
  root.id = 'root';
  if (!c) return root;
  const conv = (x: Condition): UiNode => {
    if (x.type === 'rule') return { id: uid(), type: 'rule', field: x.field, operator: x.operator, value: x.value ?? '' };
    if (x.op === 'NOT' && x.children.length === 1 && x.children[0]!.type === 'group' && (x.children[0] as { op: string }).op === 'OR') {
      return { id: uid(), type: 'group', mode: 'none', children: (x.children[0] as { children: Condition[] }).children.map(conv) };
    }
    if (x.op === 'NOT') return { id: uid(), type: 'group', mode: 'none', children: x.children.map(conv) };
    return { id: uid(), type: 'group', mode: x.op === 'OR' ? 'any' : 'all', children: x.children.map(conv) };
  };
  const top = conv(c);
  if (top.type === 'group') { root.mode = top.mode; root.children = top.children; } else root.children = [top];
  return root;
}

export const countRules = (c: Condition | null): number => (c === null ? 0 : c.type === 'rule' ? 1 : c.children.reduce((a, k) => a + countRules(k), 0));

const PHRASE: Record<Operator, string> = {
  equals: 'is', not_equals: 'is not', contains: 'contains', not_contains: 'does not contain', starts_with: 'starts with', ends_with: 'ends with',
  is_empty: 'is empty', is_not_empty: 'is not empty', in: 'is any of', not_in: 'is none of', gt: 'is above', lt: 'is below',
};

/** Operator wording that fits the field: dates are "after/before", tags and lists "include". */
function phrase(op: Operator, kind: string): string {
  if (kind === 'date' || kind === 'custom_date') return op === 'gt' ? 'is after' : op === 'lt' ? 'is before' : PHRASE[op];
  if (kind === 'tags' || kind === 'lists') return op === 'contains' ? 'includes' : op === 'not_contains' ? 'does not include' : PHRASE[op];
  return PHRASE[op];
}

/** Plain-language summary of a filter, for segment cards. */
export function describe(c: Condition | null, custom: CustomFieldDef[] = []): string {
  if (!c) return 'Everyone';
  const label = (f: string) => (f.startsWith('custom.') ? custom.find((x) => x.key === f.slice(7))?.label ?? f.slice(7) : FILTER_FIELDS.find((x) => x.key === f)?.label ?? f);
  if (c.type === 'rule') {
    const value = VALUELESS_OPERATORS.includes(c.operator) ? '' : ` ${Array.isArray(c.value) ? c.value.join(', ') : String(c.value)}`;
    return `${label(c.field)} ${phrase(c.operator, fieldKind(c.field, custom))}${value}`;
  }
  const parts = c.children.map((k) => describe(k, custom));
  return c.op === 'NOT' ? `not (${parts.join(' ')})` : parts.join(c.op === 'AND' ? ' and ' : ' or ');
}
