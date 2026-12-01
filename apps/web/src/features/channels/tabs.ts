/** The sections of the Channels page, in the order shown. Each one is its own address so it can be linked to and bookmarked. */
export const CHANNEL_TABS = [
  { id: 'mailboxes', href: '/channels/mailboxes', label: 'Mailboxes' },
  { id: 'whatsapp', href: '/channels/whatsapp', label: 'WhatsApp' },
  { id: 'sms', href: '/channels/sms', label: 'SMS' },
] as const;

export type ChannelTabId = (typeof CHANNEL_TABS)[number]['id'];

/** Where the Channels page opens, and where the old /mailboxes address now leads. */
export const CHANNELS_HOME = CHANNEL_TABS[0].href;
