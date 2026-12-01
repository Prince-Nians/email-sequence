import type { Metadata } from 'next';
import { ConnectionPanel } from '@/features/channels/connection-panel';

export const metadata: Metadata = { title: 'WhatsApp · Channels' };

export default function WhatsAppPage() {
  return <ConnectionPanel channel="whatsapp" />;
}
