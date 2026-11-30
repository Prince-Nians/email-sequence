import { notFound } from 'next/navigation';
import { Hammer } from 'lucide-react';
import { PageHeader } from '@/components/shell/page-header';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ALL_NAV } from '@/lib/nav';

const BUILT = new Set(['/dashboard', '/campaigns', '/mailboxes', '/settings', '/leads', '/templates']);

export function generateStaticParams() {
  return ALL_NAV.filter((n) => !BUILT.has(n.href)).map((n) => ({ section: n.href.slice(1) }));
}

/** Honest placeholder for modules that are designed but not yet built. */
export default async function SectionPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  const item = ALL_NAV.find((n) => n.href === `/${section}` && !BUILT.has(n.href));
  if (!item) notFound();
  return (
    <>
      <PageHeader title={item.label} description={item.summary} />
      <Card>
        <EmptyState
          icon={Hammer}
          title="Not built yet"
          description={`${item.label} is planned for milestone ${item.milestone} in the development plan. Nothing here is functional yet.`}
        />
      </Card>
    </>
  );
}
