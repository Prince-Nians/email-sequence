import type { Metadata } from 'next';
import { MailboxesView } from '@/features/mailboxes/mailboxes-view';

export const metadata: Metadata = { title: 'Mailboxes · Channels' };

export default function MailboxesPage() {
  return (
    <>
      <p className="-mt-3 mb-5 max-w-2xl text-sm text-ink-2">The email accounts campaigns send from, with daily limits and a connection check for sending and for reading replies.</p>
      <MailboxesView />
    </>
  );
}
