import type { CustomFieldType, LeadStatus } from '@prisma/client';
import { STARTER_TEMPLATES, type StarterTemplate } from '@niansmail/shared';

/**
 * Demo workspace data: invented people at invented companies, so a fresh workspace has something to filter,
 * segment and import against. Every address ends in `.example`, a top-level domain reserved so that it can never
 * belong to a real mailbox; nothing seeded here can ever reach a real person if a campaign is sent later.
 */
export const DEMO_SOURCE = 'demo';
export const DEMO_EMAIL_SUFFIX = '.example';

export interface DemoLead {
  email: string; firstName: string; lastName: string; company: string; jobTitle: string; phone: string | null; website: string;
  country: string; location: string; industry: string; companySize: string; status: LeadStatus; ownedByUser: boolean;
  custom: Record<string, string | number | boolean>; tags: string[]; lists: string[];
  createdAt: Date; lastActivityAt: Date | null; note: string | null;
}
export interface DemoDataset {
  customFields: { key: string; label: string; type: CustomFieldType }[];
  tags: string[];
  lists: string[];
  segments: { name: string; filter: unknown }[];
  /** The starter email templates, so a demo workspace has something on its Templates page. */
  templates: readonly StarterTemplate[];
  leads: DemoLead[];
}

type Plan = 'free' | 'team' | 'pro' | 'enterprise';
interface Company {
  name: string; slug: string; industry: string; size: string; country: string; city: string; plan: Plan; seats: number; customer: boolean;
  people: [first: string, last: string, title: string][];
}

const COMPANIES: Company[] = [
  { name: 'Northwind Labs', slug: 'northwind-labs', industry: 'Software', size: '51-200', country: 'United Kingdom', city: 'London', plan: 'pro', seats: 40, customer: false,
    people: [['Amara', 'Okafor', 'CEO'], ['Tomas', 'Lindqvist', 'Head of Sales'], ['Priya', 'Raman', 'Marketing Manager']] },
  { name: 'Harbor & Pine', slug: 'harbor-and-pine', industry: 'Retail', size: '201-500', country: 'United States', city: 'Portland', plan: 'enterprise', seats: 120, customer: true,
    people: [['Callum', 'Reeves', 'Founder'], ['Mei', 'Tanaka', 'Head of E-commerce'], ['Diego', 'Salvatierra', 'Operations Director']] },
  { name: 'Quill Analytics', slug: 'quill-analytics', industry: 'Data and analytics', size: '11-50', country: 'India', city: 'Bengaluru', plan: 'team', seats: 12, customer: false,
    people: [['Ananya', 'Iyer', 'Co-founder'], ['Rohan', 'Mehta', 'VP Sales'], ['Kavya', 'Nair', 'Growth Lead']] },
  { name: 'Brightwater Logistics', slug: 'brightwater-logistics', industry: 'Logistics', size: '501-1000', country: 'Germany', city: 'Hamburg', plan: 'enterprise', seats: 300, customer: true,
    people: [['Lena', 'Hoffmann', 'Managing Director'], ['Jonas', 'Becker', 'Procurement Lead'], ['Sofia', 'Brandt', 'Marketing Director']] },
  { name: 'Marlow Health', slug: 'marlow-health', industry: 'Healthcare', size: '201-500', country: 'United States', city: 'Austin', plan: 'pro', seats: 85, customer: false,
    people: [['Imani', 'Brooks', 'Chief Operating Officer'], ['Ethan', 'Walsh', 'Head of Partnerships'], ['Grace', 'Delgado', 'Revenue Operations Manager']] },
  { name: 'Copperleaf Capital', slug: 'copperleaf-capital', industry: 'Financial services', size: '51-200', country: 'United Kingdom', city: 'Edinburgh', plan: 'team', seats: 25, customer: false,
    people: [['Oliver', 'Sinclair', 'Managing Partner'], ['Fiona', 'McAllister', 'Head of Business Development'], ['Harun', 'Yilmaz', 'Marketing Manager']] },
  { name: 'Tidewell Energy', slug: 'tidewell-energy', industry: 'Energy', size: '1001-5000', country: 'Canada', city: 'Calgary', plan: 'enterprise', seats: 600, customer: false,
    people: [['Noelle', 'Tremblay', 'VP Sales'], ['Marcus', 'Kowalski', 'Procurement Director'], ['Aisha', 'Rahman', 'Sustainability Lead']] },
  { name: 'Lumen Studio', slug: 'lumen-studio', industry: 'Design', size: '11-50', country: 'Netherlands', city: 'Utrecht', plan: 'free', seats: 8, customer: true,
    people: [['Pieter', 'de Vries', 'Creative Director'], ['Sanne', 'Jansen', 'Account Manager'], ['Luca', 'Moretti', 'Founder']] },
  { name: 'Ironbridge Systems', slug: 'ironbridge-systems', industry: 'IT services', size: '201-500', country: 'India', city: 'Pune', plan: 'pro', seats: 90, customer: false,
    people: [['Vikram', 'Desai', 'CEO'], ['Meera', 'Kulkarni', 'Head of Delivery'], ['Arjun', 'Bhatt', 'Sales Director']] },
  { name: 'Saffron & Co', slug: 'saffron-and-co', industry: 'Food and beverage', size: '51-200', country: 'Singapore', city: 'Singapore', plan: 'team', seats: 30, customer: false,
    people: [['Mei Ling', 'Tan', 'Founder'], ['Rafael', 'Costa', 'Head of Wholesale'], ['Nadia', 'Hussein', 'Marketing Lead']] },
  { name: 'Meridian Robotics', slug: 'meridian-robotics', industry: 'Manufacturing', size: '51-200', country: 'Japan', city: 'Osaka', plan: 'pro', seats: 55, customer: true,
    people: [['Haruto', 'Sato', 'Sales Director'], ['Yuki', 'Nakamura', 'Head of Marketing'], ['Daniel', 'Okoye', 'Business Development Manager']] },
  { name: 'Fernhill Education', slug: 'fernhill-education', industry: 'Education', size: '11-50', country: 'Australia', city: 'Melbourne', plan: 'free', seats: 10, customer: false,
    people: [['Eleanor', 'Whitfield', 'Head of Partnerships'], ['Tane', 'Rangi', 'Founder'], ['Chloe', 'Marchetti', 'Marketing Manager']] },
];

/** One status per lead, in order, so the list shows a realistic spread and counts are stable. */
const STATUSES: LeadStatus[] = [
  'interested', 'contacted', 'new', 'replied', 'new', 'new', 'contacted', 'new', 'not_interested', 'new', 'contacted', 'new',
  'replied', 'new', 'contacted', 'interested', 'new', 'new', 'contacted', 'replied', 'new', 'bounced', 'new', 'contacted',
  'interested', 'new', 'new', 'contacted', 'new', 'replied', 'new', 'contacted', 'new', 'not_interested', 'new', 'unsubscribed',
];

const DAY = 86_400_000;
const emailPart = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');

export function buildDemoDataset(now: Date = new Date()): DemoDataset {
  const leads: DemoLead[] = [];
  COMPANIES.forEach((c, ci) => {
    c.people.forEach(([first, last, title], pi) => {
      const i = ci * 3 + pi;
      const status = STATUSES[i]!;
      const createdAt = new Date(now.getTime() - (44 - i) * DAY + i * 37 * 60_000);
      const touched = status === 'new' ? null : new Date(Math.min(now.getTime(), createdAt.getTime() + (2 + (i % 5)) * DAY));
      const custom: DemoLead['custom'] = { plan: c.plan, seats: c.seats, is_customer: c.customer };
      if (c.customer) custom.renewal_date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 60 + ci * 21)).toISOString();

      const tags = ['demo'];
      if (pi === 0 && (c.plan === 'enterprise' || c.plan === 'pro')) tags.push('vip');
      if (i % 3 === 1) tags.push('webinar-nov');
      if (c.plan === 'enterprise') tags.push('enterprise');

      const lists: string[] = [];
      if ((status === 'new' || status === 'contacted') && c.seats >= 25) lists.push('Q4 targets');
      if (tags.includes('webinar-nov')) lists.push('Webinar attendees');
      if (c.plan === 'enterprise') lists.push('Enterprise accounts');

      const note = status === 'replied' ? `Replied asking about pricing for ${c.seats} seats. Send the plan comparison.`
        : status === 'interested' ? 'Wants a walkthrough next week. Loop in a teammate who runs outreach.'
        : status === 'contacted' && i % 2 === 0 ? 'Left a voicemail. Follow up on Thursday.' : null;

      leads.push({
        email: `${emailPart(first)}.${emailPart(last)}@${c.slug}${DEMO_EMAIL_SUFFIX}`,
        firstName: first, lastName: last, company: c.name, jobTitle: title,
        phone: c.country === 'United States' ? `+1 555 01${String(i % 100).padStart(2, '0')}` : null,
        website: `https://${c.slug}${DEMO_EMAIL_SUFFIX}`, country: c.country, location: c.city, industry: c.industry, companySize: c.size,
        status, ownedByUser: i % 4 === 0, custom, tags, lists, createdAt, lastActivityAt: touched, note,
      });
    });
  });

  const rule = (field: string, operator: string, value: unknown) => ({ type: 'group', op: 'AND', children: [{ type: 'rule', field, operator, value }] });
  return {
    customFields: [
      { key: 'plan', label: 'Plan', type: 'text' },
      { key: 'seats', label: 'Seats', type: 'number' },
      { key: 'is_customer', label: 'Customer', type: 'boolean' },
      { key: 'renewal_date', label: 'Renewal date', type: 'date' },
    ],
    tags: ['demo', 'vip', 'webinar-nov', 'enterprise'],
    lists: ['Q4 targets', 'Webinar attendees', 'Enterprise accounts'],
    segments: [
      { name: 'Large teams', filter: rule('custom.seats', 'gt', 20) },
      { name: 'United Kingdom', filter: rule('country', 'equals', 'United Kingdom') },
      { name: 'Warm leads', filter: rule('status', 'in', ['replied', 'interested']) },
      { name: 'Customers', filter: rule('custom.is_customer', 'equals', true) },
    ],
    templates: STARTER_TEMPLATES,
    leads,
  };
}
