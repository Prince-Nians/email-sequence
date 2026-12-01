import { describe, expect, it } from 'vitest';
import { UNCONNECTED } from '@/features/sequence/channels';
import { CHANNEL_TABS, CHANNELS_HOME } from './tabs';

describe('channel tabs', () => {
  it('lists mailboxes, WhatsApp and SMS in that order, each under /channels with its own address', () => {
    expect(CHANNEL_TABS.map((t) => t.label)).toEqual(['Mailboxes', 'WhatsApp', 'SMS']);
    expect(CHANNEL_TABS.map((t) => t.href)).toEqual(['/channels/mailboxes', '/channels/whatsapp', '/channels/sms']);
    expect(new Set(CHANNEL_TABS.map((t) => t.href)).size).toBe(CHANNEL_TABS.length);
  });

  it('opens on the mailboxes, which is where the old /mailboxes address leads', () => {
    expect(CHANNELS_HOME).toBe('/channels/mailboxes');
  });

  it('shows a "not connected" page for exactly the channels the campaign editor reports as not connected', () => {
    const notBuilt = CHANNEL_TABS.map((t) => t.id).filter((id) => id !== 'mailboxes').sort();
    expect(notBuilt).toEqual(Object.keys(UNCONNECTED).sort());
  });
});
