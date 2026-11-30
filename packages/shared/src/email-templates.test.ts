import { describe, expect, it } from 'vitest';
import { stepsSchema } from './campaigns';
import { emailTemplateSchema, STARTER_SEQUENCES, STARTER_TEMPLATES, stepsFromSequence, stepsFromTemplate, TEMPLATE_CATEGORIES } from './email-templates';
import { bracketPlaceholders, renderTemplate, SAMPLE_LEAD, templateProblems } from './templates';

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

describe('template input', () => {
  it('trims names and subjects, keeps the body as written, and defaults the category', () => {
    const r = emailTemplateSchema.parse({ name: '  Intro  ', subject: '  Hi  ', body: '  Hello\n\nThere ' });
    expect(r).toEqual({ name: 'Intro', category: 'Other', subject: 'Hi', body: '  Hello\n\nThere ' });
  });

  it('refuses a missing name, subject or body, line breaks in the subject, an unknown category and a huge body', () => {
    const ok = { name: 'n', subject: 's', body: 'b' };
    expect(emailTemplateSchema.safeParse({ ...ok, name: ' ' }).success).toBe(false);
    expect(emailTemplateSchema.safeParse({ ...ok, subject: 'a\nb' }).success).toBe(false);
    expect(emailTemplateSchema.safeParse({ ...ok, body: '' }).success).toBe(false);
    expect(emailTemplateSchema.safeParse({ ...ok, category: 'Spam' }).success).toBe(false);
    expect(emailTemplateSchema.safeParse({ ...ok, body: 'x'.repeat(20_001) }).success).toBe(false);
  });
});

describe('the starter library', () => {
  it('has distinct ids and names, valid categories, and passes the same validation as a saved template', () => {
    expect(new Set(STARTER_TEMPLATES.map((t) => t.id)).size).toBe(STARTER_TEMPLATES.length);
    expect(new Set(STARTER_TEMPLATES.map((t) => t.name.toLowerCase())).size).toBe(STARTER_TEMPLATES.length);
    for (const t of STARTER_TEMPLATES) {
      expect(TEMPLATE_CATEGORIES, t.id).toContain(t.category);
      expect(emailTemplateSchema.safeParse(t).success, t.id).toBe(true);
      expect(t.description.length, t.id).toBeGreaterThan(15);
    }
    expect(STARTER_TEMPLATES.length).toBeGreaterThanOrEqual(10);
    for (const c of TEMPLATE_CATEGORIES.filter((c) => c !== 'Other')) expect(STARTER_TEMPLATES.some((t) => t.category === c), c).toBe(true);
  });

  it('uses only real variables, each with a fallback, so none can block a send', () => {
    for (const t of STARTER_TEMPLATES) {
      expect(templateProblems(`${t.subject}\n${t.body}`), t.id).toEqual({ missingFallback: [], unknown: [] });
    }
  });

  it('renders cleanly for a lead with every detail and for a lead with none', () => {
    for (const t of STARTER_TEMPLATES) {
      for (const lead of [SAMPLE_LEAD, {}]) {
        const subject = renderTemplate(t.subject, lead);
        const body = renderTemplate(t.body, lead);
        expect([...subject.missing, ...subject.unknown, ...body.missing, ...body.unknown], t.id).toEqual([]);
        expect(subject.text, t.id).not.toMatch(/\{\{|\}\}/);
        expect(subject.text, t.id).not.toMatch(/ ,|\( \)|, ,/);
      }
    }
  });

  it('is short and plain: a brief subject, a body of a few lines, no shouting, no spam phrases', () => {
    const spam = /\b(act now|guarantee[d]?|100%|urgent|limited time|click here|buy now|winner|risk[- ]free|no obligation to buy)\b|\$\$|!!/i;
    for (const t of STARTER_TEMPLATES) {
      expect(t.subject.length, `${t.id} subject`).toBeLessThanOrEqual(70);
      expect(words(t.body), `${t.id} words`).toBeGreaterThanOrEqual(25);
      expect(words(t.body), `${t.id} words`).toBeLessThanOrEqual(110);
      expect(`${t.subject} ${t.body}`, t.id).not.toMatch(spam);
      expect(t.subject, t.id).not.toMatch(/!/);
      expect(t.body, t.id).not.toMatch(/[A-Z]{6,}/);
      expect(t.body, t.id).not.toMatch(/[ \t]+$/m);
    }
  });

  it('keeps prompts to the author short and signs off with a prompt for the sender\'s name', () => {
    for (const t of STARTER_TEMPLATES) {
      expect(t.body.trimEnd().endsWith('[Your name]'), t.id).toBe(true);
      for (const b of bracketPlaceholders(`${t.subject} ${t.body}`)) expect(b.length, `${t.id} ${b}`).toBeLessThanOrEqual(50);
    }
  });
});

const counter = () => { let n = 0; return () => `s${++n}`; };

describe('starting a campaign from a template', () => {
  it('makes one email step with the template\'s subject and body, valid as a campaign step', () => {
    const t = STARTER_TEMPLATES[0]!;
    const steps = stepsFromTemplate(t, counter());
    expect(steps).toEqual([{ id: 's1', type: 'email', config: { subject: t.subject, body: t.body } }]);
    expect(stepsSchema.safeParse(steps).success).toBe(true);
  });
});

describe('the ready-made sequences', () => {
  it('only use templates that exist, start and end with an email, and wait between emails for a sensible time', () => {
    expect(STARTER_SEQUENCES.length).toBeGreaterThanOrEqual(3);
    expect(new Set(STARTER_SEQUENCES.map((s) => s.id)).size).toBe(STARTER_SEQUENCES.length);
    for (const seq of STARTER_SEQUENCES) {
      expect(seq.emails.length, seq.id).toBeGreaterThanOrEqual(2);
      expect(seq.emails[0]!.waitDays, `${seq.id} first`).toBe(0);
      seq.emails.slice(1).forEach((e, i) => { expect(e.waitDays, `${seq.id} wait ${i + 1}`).toBeGreaterThanOrEqual(2); expect(e.waitDays, `${seq.id} wait ${i + 1}`).toBeLessThanOrEqual(10); });
      for (const e of seq.emails) expect(STARTER_TEMPLATES.some((t) => t.id === e.templateId), `${seq.id} ${e.templateId}`).toBe(true);
      expect(seq.description.length, seq.id).toBeGreaterThan(20);
    }
  });

  it('turn into valid steps: email, wait, email, wait, email, with fresh ids and the right gaps', () => {
    for (const seq of STARTER_SEQUENCES) {
      const steps = stepsFromSequence(seq, counter());
      expect(steps.map((s) => s.type), seq.id).toEqual(seq.emails.flatMap((_, i) => (i === 0 ? ['email'] : ['wait', 'email'])));
      expect(stepsSchema.safeParse(steps).success, seq.id).toBe(true);
      expect(new Set(steps.map((s) => s.id)).size).toBe(steps.length);
      const waits = steps.filter((s) => s.type === 'wait').map((s) => Number(s.config.amount));
      expect(waits, seq.id).toEqual(seq.emails.slice(1).map((e) => e.waitDays));
      steps.filter((s) => s.type === 'wait').forEach((s) => expect(s.config.unit).toBe('days'));
    }
  });

  it('copies each email from its starter template exactly', () => {
    const seq = STARTER_SEQUENCES[0]!;
    const emails = stepsFromSequence(seq, counter()).filter((s) => s.type === 'email');
    seq.emails.forEach((e, i) => {
      const t = STARTER_TEMPLATES.find((x) => x.id === e.templateId)!;
      expect(emails[i]!.config).toEqual({ subject: t.subject, body: t.body });
    });
  });

  it('refuses a sequence that names a template that does not exist, instead of building half of it', () => {
    expect(() => stepsFromSequence({ id: 'x', name: 'x', description: 'x', emails: [{ templateId: 'nope', waitDays: 0 }] }, counter())).toThrow(/does not exist/);
  });
});
