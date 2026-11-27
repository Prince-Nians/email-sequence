import { PageHeader } from '@/components/shell/page-header';
import { LeadsTabs } from '@/features/leads/leads-tabs';

export default function LeadsBrowseLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PageHeader title="Leads" description="Import contacts, filter them, and group them into lists and segments." />
      <LeadsTabs />
      {children}
    </>
  );
}
