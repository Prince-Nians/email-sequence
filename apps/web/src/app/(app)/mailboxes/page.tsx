import { redirect } from 'next/navigation';
import { CHANNELS_HOME } from '@/features/channels/tabs';

/** The mailboxes now live under Channels. This keeps old links and bookmarks working. */
export default function OldMailboxesAddress() {
  redirect(CHANNELS_HOME);
}
