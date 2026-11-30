import type { Metadata } from 'next';
import { PageHeader } from '@/components/shell/page-header';
import { TemplatesView } from '@/features/templates/templates-view';

export const metadata: Metadata = { title: 'Templates' };

export default async function TemplatesPage({ searchParams }: { searchParams: Promise<{ use?: string }> }) {
  const { use } = await searchParams;
  const intent = use === 'sequence' ? 'sequence' : use === 'template' ? 'template' : undefined;
  return (
    <>
      <PageHeader title="Templates" description="Emails you use again and again, with variables filled in for each lead. Start a campaign from one, or from a ready-made sequence." />
      <TemplatesView intent={intent} />
    </>
  );
}
