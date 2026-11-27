import type { Metadata } from 'next';
import { CustomFieldsManager } from '@/features/leads/managers';

export const metadata: Metadata = { title: 'Custom fields' };

export default function CustomFieldsPage() {
  return <CustomFieldsManager />;
}
