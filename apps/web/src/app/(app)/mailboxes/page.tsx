import { Mail } from 'lucide-react';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/shell/page-header';
import { Card } from '@/components/ui/card';
import { IconTile } from '@/components/ui/empty-state';
import { ConnectMailbox } from './connect-dialog';

export const metadata: Metadata = { title: 'Mailboxes' };

const COLUMNS = ['Email', 'Provider', 'Status', 'Sent today', 'Health'];

export default function MailboxesPage() {
  return (
    <>
      <PageHeader title="Mailboxes" description="The email accounts campaigns send from, with daily limits and health." actions={<ConnectMailbox />} />
      <Card className="overflow-hidden">
        <div className="grid grid-cols-[2fr_1fr_1fr_1fr_1fr] gap-4 border-b border-line bg-canvas px-5 py-2.5 text-xs font-medium text-ink-3 max-md:hidden">
          {COLUMNS.map((c) => <span key={c}>{c}</span>)}
        </div>
        <div className="flex flex-col items-center px-6 py-14 text-center">
          <IconTile icon={Mail} size="lg" />
          <h2 className="mt-5 font-display t-h5">No mailboxes connected</h2>
          <p className="mt-1 max-w-md text-sm text-ink-2">Connect at least one mailbox before you launch a campaign. Each mailbox gets its own daily limit, sending hours and health score.</p>
          <div className="mt-5"><ConnectMailbox /></div>
        </div>
      </Card>
      <p className="mt-4 max-w-2xl text-sm text-ink-3">Health is based on bounce and complaint rates from your own sends. It is not a prediction of inbox placement.</p>
    </>
  );
}
