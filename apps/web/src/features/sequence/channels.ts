import { Linkedin, Mail, MessageCircle, Smartphone, type LucideIcon } from 'lucide-react';
import type { MailboxDto } from '@niansmail/shared';
import type { StepType } from './model';
import type { Tone } from './step-meta';

/**
 * The four ways a campaign can reach a lead. What each one can do today is stated plainly, because only email is built:
 * LinkedIn is tasks for a person (never automated), and WhatsApp and SMS arrive with milestone M7 (adapter plus consent).
 */
export type Channel = 'email' | 'linkedin' | 'whatsapp' | 'sms';
export const CHANNEL_ORDER: Channel[] = ['email', 'linkedin', 'whatsapp', 'sms'];

export interface ChannelInfo {
  label: string;
  icon: LucideIcon;
  tone: Tone;
  stepType: StepType;
  /** What this channel does, in one line. */
  tagline: string;
  /** Longer explanation of what the channel is and where it stands. */
  detail: string;
}

export const CHANNELS: Record<Channel, ChannelInfo> = {
  email: {
    label: 'Email', icon: Mail, tone: 'brand', stepType: 'email',
    tagline: 'Automated emails from your mailboxes',
    detail: 'Emails go out from the mailbox you choose, within its daily limit. Connect a Gmail, Microsoft 365 or SMTP mailbox to send.',
  },
  linkedin: {
    label: 'LinkedIn', icon: Linkedin, tone: 'info', stepType: 'linkedin_task',
    tagline: 'Tasks for your team to do by hand',
    detail: 'NiansMail never logs in to LinkedIn or sends anything for you. Each LinkedIn step becomes a task for a teammate to do themselves. Assigning and tracking tasks arrives in milestone M7.',
  },
  whatsapp: {
    label: 'WhatsApp', icon: MessageCircle, tone: 'ok', stepType: 'whatsapp',
    tagline: 'Template and reply messages',
    detail: 'Needs a WhatsApp Business number, message templates approved by WhatsApp, and leads who have agreed to be messaged. You can draft WhatsApp steps now; they cannot send until WhatsApp sending is built in milestone M7.',
  },
  sms: {
    label: 'SMS', icon: Smartphone, tone: 'neutral', stepType: 'sms',
    tagline: 'Text messages with opt-out handling',
    detail: 'Needs an SMS number from your provider (Twilio first). Replies of STOP will opt the lead out. You can draft SMS steps now; they cannot send until SMS sending is built in milestone M7.',
  },
};

/** Step types whose channel cannot send yet, with the message shown on the step. */
export const UNCONNECTED: Partial<Record<StepType, string>> = {
  whatsapp: 'Sending WhatsApp messages is not built yet (milestone M7), so this step cannot send.',
  sms: 'Sending SMS is not built yet (milestone M7), so this step cannot send.',
};

export function channelOf(type: StepType): Channel | null {
  return CHANNEL_ORDER.find((c) => CHANNELS[c].stepType === type) ?? null;
}

export interface ChannelStatus { text: string; tone: Tone }
/** What the email channel can say now, from the workspace's real mailboxes. `undefined` means they have not loaded yet. */
export function emailChannelStatus(mailboxes: MailboxDto[] | undefined): ChannelStatus {
  if (!mailboxes) return { text: 'Checking mailboxes…', tone: 'neutral' };
  if (mailboxes.length === 0) return { text: 'No mailbox connected', tone: 'warn' };
  const ready = mailboxes.filter((m) => m.status === 'connected').length;
  const broken = mailboxes.filter((m) => m.status === 'error').length;
  const noun = (n: number) => `${n} mailbox${n === 1 ? '' : 'es'}`;
  if (ready === 0) return { text: broken > 0 ? `${noun(broken)} need${broken === 1 ? 's' : ''} attention` : 'All mailboxes paused', tone: 'warn' };
  return { text: `${noun(ready)} ready${broken > 0 ? `, ${broken} need${broken === 1 ? 's' : ''} attention` : ''}`, tone: broken > 0 ? 'warn' : 'ok' };
}
