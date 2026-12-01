import type { Metadata } from 'next';
import { ConnectionPanel } from '@/features/channels/connection-panel';

export const metadata: Metadata = { title: 'SMS · Channels' };

export default function SmsPage() {
  return <ConnectionPanel channel="sms" />;
}
