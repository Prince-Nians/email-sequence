import type { Metadata } from 'next';
import { ListsManager } from '@/features/leads/managers';

export const metadata: Metadata = { title: 'Lists' };

export default function ListsPage() {
  return <ListsManager />;
}
