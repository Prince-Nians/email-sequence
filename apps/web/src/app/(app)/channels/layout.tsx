import { PageHeader } from '@/components/shell/page-header';
import { ChannelsTabs } from '@/features/channels/channels-tabs';

export default function ChannelsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PageHeader title="Channels" description="The accounts and numbers campaigns reach people from: email mailboxes, WhatsApp and SMS." />
      <ChannelsTabs />
      {children}
    </>
  );
}
