import { redirect } from 'next/navigation';
import { CHANNELS_HOME } from '@/features/channels/tabs';

export default function ChannelsIndex() {
  redirect(CHANNELS_HOME);
}
