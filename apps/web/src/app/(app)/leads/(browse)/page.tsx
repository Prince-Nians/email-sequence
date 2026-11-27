import type { Metadata } from 'next';
import { LeadsTable } from '@/features/leads/leads-table';

export const metadata: Metadata = { title: 'Leads' };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function LeadsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const id = (v: string | undefined) => (v && v.length <= 64 ? v : undefined);
  return <LeadsTable initialListId={id(one(sp.listId))} initialSegmentId={id(one(sp.segmentId))} initialQuery={one(sp.q)?.slice(0, 200)} />;
}
