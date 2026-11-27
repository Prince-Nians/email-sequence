import type { Metadata } from 'next';
import { LeadProfile } from '@/features/leads/lead-profile';

export const metadata: Metadata = { title: 'Lead' };

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LeadProfile key={id} id={id} />;
}
