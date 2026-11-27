import {
  BarChart3, FileText, Flame, Inbox, LayoutDashboard, Mail, Plug, Send, Settings, ShieldCheck, Users,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Milestone (DEVELOPMENT_PLAN.md) in which this module is built. */
  milestone: string;
  summary: string;
}
export interface NavGroup { label?: string; items: NavItem[] }

const item = (href: string, label: string, icon: LucideIcon, milestone: string, summary: string): NavItem => ({ href, label, icon, milestone, summary });

export const NAV_GROUPS: NavGroup[] = [
  { items: [item('/dashboard', 'Home', LayoutDashboard, 'M2', 'Your outreach at a glance.')] },
  {
    label: 'Outreach',
    items: [
      item('/campaigns', 'Campaigns', Send, 'M6', 'Build a sequence, choose who receives it, and launch. Each lead moves through it on their own schedule.'),
      item('/templates', 'Templates', FileText, 'M6', 'Reusable emails with personalization variables and fallbacks.'),
      item('/inbox', 'Inbox', Inbox, 'M6', 'Replies from every channel in one place.'),
    ],
  },
  { label: 'Audience', items: [item('/leads', 'Leads', Users, 'M3', 'Import contacts, filter them, group them into lists and segments.')] },
  {
    label: 'Sending',
    items: [
      item('/mailboxes', 'Mailboxes', Mail, 'M4', 'Connect Gmail, Microsoft 365 or SMTP accounts and set daily limits and schedules.'),
      item('/warm-up', 'Warm-up', Flame, 'later', 'Gradually build sending volume on a mailbox. Needs a provider decision first.'),
      item('/deliverability', 'Deliverability', ShieldCheck, 'M6', 'Bounces, complaints, unsubscribes and the suppression list.'),
    ],
  },
  { label: 'Insights', items: [item('/analytics', 'Analytics', BarChart3, 'M8', 'Campaign, mailbox and sequence-step performance.')] },
  {
    label: 'Others',
    items: [
      item('/integrations', 'Integrations', Plug, 'M7', 'WhatsApp, SMS, webhooks and CRM connections.'),
      item('/settings', 'Settings', Settings, 'M2', 'Profile, workspace, team, security, API keys and billing.'),
    ],
  },
];
export const ALL_NAV = NAV_GROUPS.flatMap((g) => g.items);
