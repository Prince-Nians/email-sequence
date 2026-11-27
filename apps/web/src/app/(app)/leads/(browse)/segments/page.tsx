import type { Metadata } from 'next';
import { SegmentsManager } from '@/features/leads/managers';

export const metadata: Metadata = { title: 'Segments' };

export default function SegmentsPage() {
  return <SegmentsManager />;
}
