import type { Metadata } from 'next';
import { PageHeader } from '@/components/shell/page-header';
import { MailboxesView } from '@/features/mailboxes/mailboxes-view';

export const metadata: Metadata = { title: 'Mailboxes' };

export default function MailboxesPage() {
  return (
    <>
      <PageHeader title="Mailboxes" description="The email accounts campaigns send from, with daily limits and a connection check for sending and for reading replies." />
      <MailboxesView />
    </>
  );
}
