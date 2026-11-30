import { z } from 'zod';
import { CONTROL_CHARS_MESSAGE, noControlChars } from './auth';
import type { StepInput } from './campaigns';

/** Saved email templates: a subject and a body with {{variable|fallback}} placeholders, reusable across campaigns. */
export const TEMPLATE_CATEGORIES = ['Cold outreach', 'Follow-up', 'Meetings', 'Events', 'Re-engagement', 'Other'] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

export const MAX_TEMPLATES_PER_WORKSPACE = 300;

export const emailTemplateSchema = z.object({
  name: z.string({ required_error: 'Name the template.' }).trim().min(1, 'Name the template.').max(80, 'Use 80 characters or fewer.').regex(noControlChars, CONTROL_CHARS_MESSAGE),
  category: z.enum(TEMPLATE_CATEGORIES).default('Other'),
  subject: z.string({ required_error: 'Enter a subject.' }).trim().min(1, 'Enter a subject.').max(300, 'Use 300 characters or fewer.').regex(noControlChars, CONTROL_CHARS_MESSAGE),
  body: z.string({ required_error: 'Write the email body.' }).min(1, 'Write the email body.').max(20_000, 'Use 20,000 characters or fewer.').refine((v) => !v.includes('\u0000'), CONTROL_CHARS_MESSAGE),
});
export type EmailTemplateInput = z.infer<typeof emailTemplateSchema>;

export const addStartersSchema = z.object({ ids: z.array(z.string().min(1).max(60)).min(1, 'Choose at least one template.').max(50) });

export interface EmailTemplateDto {
  id: string; name: string; category: TemplateCategory; subject: string; body: string; createdAt: string; updatedAt: string;
}

export interface StarterTemplate {
  id: string;
  name: string;
  category: TemplateCategory;
  /** One line on when to use it. */
  description: string;
  subject: string;
  body: string;
}

/**
 * A starting library, written to be edited. Short, plain text, a fallback on every variable, one clear ask, and a way out.
 * Text in [square brackets] is for the author to replace before sending (the editor flags any that remain). They are
 * examples of structure, not tested wording: what works depends on the audience, so test and adjust.
 */
export const STARTER_TEMPLATES: readonly StarterTemplate[] = [
  {
    id: 'intro-short', name: 'Short intro', category: 'Cold outreach', description: 'A first message in four lines. One idea, one easy question.',
    subject: 'Quick question for {{first_name|you}}',
    body: `Hi {{first_name|there}},

I help {{industry|growing}} teams [what you do, in one sentence]. I thought it might be relevant for {{company|your team}}.

Would it be useful if I sent over a short example?

[Your name]`,
  },
  {
    id: 'intro-problem', name: 'Problem-first intro', category: 'Cold outreach', description: 'Opens with a problem the reader recognises, then how you solve it.',
    subject: '{{company|Your team}} and [the problem you solve]',
    body: `Hi {{first_name|there}},

Most teams in {{industry|your space}} tell me [the common problem] slows them down. We [how you solve it], usually within [timeframe].

If that sounds familiar, I can share how a similar company handled it. No obligation either way.

[Your name]`,
  },
  {
    id: 'intro-congrats', name: 'Congratulations on the news', category: 'Cold outreach', description: 'For when there is a real reason to write: a launch, a hire, a funding round.',
    subject: 'Congratulations to {{company|the team}}',
    body: `Hi {{first_name|there}},

I saw the news about [what happened] at {{company|your company}}. Congratulations.

When teams reach that stage, [the challenge it usually brings]. We help with [what you do], and I would be glad to share what has worked for others.

Open to a short chat?

[Your name]`,
  },
  {
    id: 'followup-bump', name: 'Gentle bump', category: 'Follow-up', description: 'A short nudge a few days after the first email.',
    subject: 'Following up with {{first_name|you}}',
    body: `Hi {{first_name|there}},

Bringing this back to the top of your inbox in case it got buried. If a call is too much, I can send a short example for {{company|your company}} instead.

[Your name]`,
  },
  {
    id: 'followup-value', name: 'Follow-up with something useful', category: 'Follow-up', description: 'Adds value instead of just asking again.',
    subject: 'Something useful for {{company|your team}}',
    body: `Hi {{first_name|there}},

I came across [link or resource] and thought of you. It covers [topic] and may help with [the problem].

If it is useful, I am happy to talk through how it applies to {{company|your team}}.

[Your name]`,
  },
  {
    id: 'followup-breakup', name: 'Closing the loop', category: 'Follow-up', description: 'A polite last message that often gets the reply the earlier ones did not.',
    subject: 'Closing the loop with {{first_name|you}}',
    body: `Hi {{first_name|there}},

I have not heard back, so I will assume the timing is not right and stop following up. If that changes, reply any time and I will pick it up from there.

Either way, all the best to {{company|you and the team}}.

[Your name]`,
  },
  {
    id: 'meeting-request', name: 'Ask for 15 minutes', category: 'Meetings', description: 'A specific, small request for a call.',
    subject: '15 minutes next week?',
    body: `Hi {{first_name|there}},

I would like to show you [what you would show] and hear how {{company|your team}} handles it today.

Would 15 minutes on [day] or [day] work? If someone else is better placed, tell me who and I will reach out to them instead.

[Your name]`,
  },
  {
    id: 'referral-ask', name: 'Ask for the right person', category: 'Meetings', description: 'When you are not sure who owns the problem.',
    subject: 'Who handles [area] at {{company|your company}}?',
    body: `Hi {{first_name|there}},

I am trying to reach whoever owns [area] at {{company|your company}}. Is that you? If not, could you point me to the right person? A name is enough.

Thank you,
[Your name]`,
  },
  {
    id: 'event-invite', name: 'Invitation to a webinar or event', category: 'Events', description: 'An invitation with the date, the topic and an easy way out.',
    subject: 'Invitation: [event name]',
    body: `Hi {{first_name|there}},

We are hosting [event name] on [date], and [topic] is what we will cover. A recording goes out afterwards if you cannot join live.

You can register here: [link]. If it is not for you, just ignore this.

[Your name]`,
  },
  {
    id: 'event-followup', name: 'After meeting at an event', category: 'Events', description: 'Follow up while the conversation is still fresh.',
    subject: 'Good to meet you at [event name]',
    body: `Hi {{first_name|there}},

Good to meet you at [event name]. You mentioned [what they said], so I thought of [link or answer].

Want to pick the conversation up this week?

[Your name]`,
  },
  {
    id: 'reengage', name: 'Re-engage an old lead', category: 'Re-engagement', description: 'For someone who went quiet, with a reason to talk again.',
    subject: 'Is this still on your radar?',
    body: `Hi {{first_name|there}},

We spoke a while back about [topic]. A lot has changed since then: [what is new].

If this is still a priority for {{company|your team}}, I would be glad to catch you up in ten minutes. If not, tell me and I will close it out on my side.

[Your name]`,
  },
];

/** Anything that can build a step id. The editor and the tests each bring their own. */
export type StepIdMaker = () => string;

/** A campaign that starts with one email, from a template's subject and body. */
export function stepsFromTemplate(t: Pick<StarterTemplate, 'subject' | 'body'>, makeId: StepIdMaker): StepInput[] {
  return [{ id: makeId(), type: 'email', config: { subject: t.subject, body: t.body } }];
}

export interface StarterSequence {
  id: string;
  name: string;
  description: string;
  /** Emails in order, each (after the first) sent after waiting `waitDays` from the one before. */
  emails: { templateId: string; waitDays: number }[];
}

/**
 * Ready-made sequences built from the starter templates: the emails, and a wait between each. The gaps are common
 * starting points (a few days between a first email and a bump, a little longer before a last one), not measured
 * optimums, and every wait can be changed in the editor.
 */
export const STARTER_SEQUENCES: readonly StarterSequence[] = [
  {
    id: 'cold-three', name: 'Cold outreach: three emails', description: 'A short intro, a gentle bump three days later, and a polite close a few days after that.',
    emails: [{ templateId: 'intro-short', waitDays: 0 }, { templateId: 'followup-bump', waitDays: 3 }, { templateId: 'followup-breakup', waitDays: 4 }],
  },
  {
    id: 'problem-led', name: 'Problem-led outreach', description: 'Opens with the problem, follows up with something useful, then closes the loop.',
    emails: [{ templateId: 'intro-problem', waitDays: 0 }, { templateId: 'followup-value', waitDays: 3 }, { templateId: 'followup-breakup', waitDays: 5 }],
  },
  {
    id: 'event-follow-up', name: 'After an event', description: 'Follow up on a conversation, then ask for a short call.',
    emails: [{ templateId: 'event-followup', waitDays: 0 }, { templateId: 'meeting-request', waitDays: 3 }],
  },
  {
    id: 'win-back', name: 'Win back an old lead', description: 'Reopen a conversation that went quiet, and close it out if there is no answer.',
    emails: [{ templateId: 'reengage', waitDays: 0 }, { templateId: 'followup-breakup', waitDays: 5 }],
  },
];

/** The steps of a ready-made sequence: each email, with a wait step before every email after the first. */
export function stepsFromSequence(seq: StarterSequence, makeId: StepIdMaker): StepInput[] {
  const steps: StepInput[] = [];
  seq.emails.forEach((e, i) => {
    const t = STARTER_TEMPLATES.find((x) => x.id === e.templateId);
    if (!t) throw new Error(`The sequence "${seq.id}" names a template that does not exist: ${e.templateId}`);
    if (i > 0 && e.waitDays > 0) steps.push({ id: makeId(), type: 'wait', config: { amount: String(e.waitDays), unit: 'days' } });
    steps.push({ id: makeId(), type: 'email', config: { subject: t.subject, body: t.body } });
  });
  return steps;
}
