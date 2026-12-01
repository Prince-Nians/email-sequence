import { ApiError } from '@/lib/api';
import type { LeadDto } from '@/features/leads/format';

export const LEADS_PAGE_SIZE = 50;

export interface LeadsPage { data: LeadDto[]; meta: { nextCursor: string | null; total?: number } }

/** The query for one page of the workspace's leads, newest first. The total is only asked for on the first page. */
export function leadsQuery({ q, cursor }: { q?: string; cursor?: string | null }): string {
  const p = new URLSearchParams({ sort: 'createdAt', dir: 'desc', limit: String(LEADS_PAGE_SIZE) });
  const search = q?.trim();
  if (search) p.set('q', search);
  if (cursor) p.set('cursor', cursor); else p.set('total', '1');
  return p.toString();
}

/** Reads one page of leads. Uses fetch rather than `api()` because the page's `meta` (cursor, total) is needed. */
export async function fetchLeadsPage(workspaceId: string, opts: { q?: string; cursor?: string | null }): Promise<LeadsPage> {
  const r = await fetch(`/api/v1/workspaces/${workspaceId}/leads?${leadsQuery(opts)}`, { credentials: 'same-origin' });
  const body = await r.json();
  if (!r.ok) throw new ApiError(r.status, body?.error?.code ?? 'INTERNAL', body?.error?.message ?? 'Something went wrong. Try again.');
  return body as LeadsPage;
}
