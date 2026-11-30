import { describe, expect, it } from 'vitest';
import type { MailboxDto } from '@niansmail/shared';
import { CHANNEL_ORDER, CHANNELS, channelOf, channelStatus, countByChannel, emailChannelStatus, UNCONNECTED } from './channels';
import { addStep, CONTACT_STEPS, newStep, type StepType } from './model';
import { STEP_GROUPS, STEP_META } from './step-meta';

describe('channels', () => {
  it('lists email, LinkedIn, WhatsApp and SMS, each tied to its own step type', () => {
    expect(CHANNEL_ORDER).toEqual(['email', 'linkedin', 'whatsapp', 'sms']);
    expect(CHANNEL_ORDER.map((c) => CHANNELS[c].stepType)).toEqual(['email', 'linkedin_task', 'whatsapp', 'sms']);
    expect(CHANNEL_ORDER.map((c) => channelOf(CHANNELS[c].stepType))).toEqual(CHANNEL_ORDER);
    expect(channelOf('wait')).toBeNull();
  });

  it('keeps the builder\'s list of message steps (the ones that get a wait) in step with the channels', () => {
    expect([...CONTACT_STEPS].sort()).toEqual(CHANNEL_ORDER.map((c) => CHANNELS[c].stepType).sort());
  });

  it('says plainly that only email is built, LinkedIn is manual, and WhatsApp and SMS are not connected', () => {
    expect(CHANNELS.linkedin.status).toMatch(/manual/i);
    expect(CHANNELS.linkedin.detail).toMatch(/never logs in/i);
    for (const c of ['whatsapp', 'sms'] as const) {
      expect(CHANNELS[c].status).toMatch(/not connected/i);
      expect(UNCONNECTED[CHANNELS[c].stepType]).toBeTruthy();
    }
    expect(UNCONNECTED.email).toBeUndefined();
    expect(UNCONNECTED.linkedin_task).toBeUndefined();
  });

  it('puts all four channel steps in the first menu group, ahead of logic and updates', () => {
    expect(STEP_GROUPS[0]).toBe('Channels');
    const inChannels = (Object.keys(STEP_META) as StepType[]).filter((t) => STEP_META[t].group === 'Channels').sort();
    expect(inChannels).toEqual(['email', 'linkedin_task', 'sms', 'whatsapp']);
    for (const t of Object.keys(STEP_META) as StepType[]) expect(STEP_GROUPS).toContain(STEP_META[t].group);
  });

  it('counts steps per channel, including inside if/else branches', () => {
    let steps = [newStep('email', 'e1'), newStep('wait', 'w'), newStep('condition', 'c')];
    steps = addStep(steps, { parentId: 'c', lane: 'yes' }, 0, newStep('whatsapp', 'wa'));
    steps = addStep(steps, { parentId: 'c', lane: 'no' }, 0, newStep('email', 'e2'));
    steps = addStep(steps, { parentId: 'c', lane: 'no' }, 1, newStep('linkedin_task', 'li'));
    expect(countByChannel(steps)).toEqual({ email: 2, linkedin: 1, whatsapp: 1, sms: 0 });
    expect(countByChannel([])).toEqual({ email: 0, linkedin: 0, whatsapp: 0, sms: 0 });
  });
});

describe('live email status from real mailboxes', () => {
  const mb = (status: MailboxDto['status']) => ({ id: status, status } as MailboxDto);
  it('says nothing is connected only once the list has loaded and is empty', () => {
    expect(emailChannelStatus(undefined)).toEqual({ text: 'Checking mailboxes…', tone: 'neutral' });
    expect(emailChannelStatus([])).toEqual({ text: 'No mailbox connected', tone: 'warn' });
  });

  it('counts the mailboxes that can send and flags the ones that cannot', () => {
    expect(emailChannelStatus([mb('connected')])).toEqual({ text: '1 mailbox ready', tone: 'ok' });
    expect(emailChannelStatus([mb('connected'), mb('connected'), mb('paused')])).toEqual({ text: '2 mailboxes ready', tone: 'ok' });
    expect(emailChannelStatus([mb('connected'), mb('error')])).toEqual({ text: '1 mailbox ready, 1 needs attention', tone: 'warn' });
    expect(emailChannelStatus([mb('error'), mb('error')])).toEqual({ text: '2 mailboxes need attention', tone: 'warn' });
    expect(emailChannelStatus([mb('paused')])).toEqual({ text: 'All mailboxes paused', tone: 'warn' });
  });

  it('only replaces the channels it is given, and keeps the fixed wording for the rest', () => {
    const o = { email: { text: '3 mailboxes ready', tone: 'ok' as const } };
    expect(channelStatus('email', o).text).toBe('3 mailboxes ready');
    expect(channelStatus('whatsapp', o).text).toBe(CHANNELS.whatsapp.status);
    expect(channelStatus('email').text).toBe(CHANNELS.email.status);
  });
});
