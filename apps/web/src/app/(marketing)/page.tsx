import { ArrowRight, GitBranch, Mail, Upload, Users } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Comparison } from '@/components/marketing/comparison';
import { EngineTimeline } from '@/components/marketing/engine-timeline';
import { FeatureCard, SectionIntro } from '@/components/marketing/feature-card';
import { CapacityPanel, ChecksPanel, InboxPanel, NumbersPanel, SequencePanel, TimelinePanel } from '@/components/marketing/panels';
import { SiteFooter } from '@/components/marketing/site-footer';
import { ProductMock } from '@/components/marketing/product-mock';
import { Reveal } from '@/components/marketing/reveal';
import { SiteHeader } from '@/components/marketing/site-header';

export const metadata: Metadata = {
  title: { absolute: 'NiansMail: outreach where every lead gets their own path' },
  description: 'Build a sequence once. NiansMail runs it separately for each lead, stops it when they reply, and never emails someone who has opted out.',
};

const STEPS = [
  { icon: Mail, title: 'Connect your mailboxes', text: 'Link Google Workspace, Microsoft 365 or your own SMTP server. Set a daily limit and sending hours for each one.' },
  { icon: Upload, title: 'Import and segment leads', text: 'Upload a CSV, match the columns, then filter by company, title, tags or any custom field.' },
  { icon: GitBranch, title: 'Build the sequence', text: 'Drag in emails, waits and if/else branches. Preview every email as a real lead before it goes out.' },
  { icon: Users, title: 'Launch and watch', text: 'Every lead has a timeline you can open. Pause, resume or cancel whenever you need to.' },
];

const FAQ = [
  { q: 'Do you guarantee inbox placement?', a: 'No, and nobody honestly can. NiansMail enforces sending limits and shows your real bounce and complaint rates, but the receiving provider decides where mail lands.' },
  { q: 'Will you help me get around spam filters?', a: 'No. We do not build tools to evade filters or provider limits. When warm-up ships it will only use approved, rate-limited methods.' },
  { q: 'Does LinkedIn get automated?', a: 'No. LinkedIn steps create a task for a person on your team. Automating LinkedIn breaks its terms.' },
  { q: 'Where are my mailbox credentials kept?', a: 'Google and Microsoft connect through their own sign-in, so your password is never shared with us. Any SMTP credentials are encrypted on the server and never sent to your browser.' },
  { q: 'Can I use it today?', a: 'Not yet. NiansMail is in early development and is being built in stages: accounts, leads, mailboxes, then the sequence engine. Sign-up is not open.' },
];

export default function HomePage() {
  return (
    <>
      <div className="bg-ink px-4 py-2 text-center text-sm text-canvas">
        <span className="font-medium">Early development.</span> NiansMail is being built in stages and sign-up is not open yet.
      </div>

      <SiteHeader />
      <section className="hero-glow grain relative pb-0 text-white">
        <div aria-hidden className="hero-grid absolute inset-0" />
        <div className="relative mx-auto w-full max-w-[1456px] px-5 pb-56 pt-[clamp(110px,10.2vw,147px)] sm:px-12">
          <a href="#features" className="rise mb-7 inline-flex h-11 items-center gap-2.5 rounded-full bg-white py-1 pl-1.5 pr-4 text-sm font-medium text-[#0d0d0e] shadow-lift transition-transform hover:scale-[1.02] active:scale-95">
            <span className="rounded-full bg-ink px-3 py-1.5 text-xs font-semibold text-white">Channels</span>
            Email, LinkedIn tasks, WhatsApp and SMS
            <ArrowRight className="size-4" aria-hidden />
          </a>
          <div className="grid items-end gap-10 lg:grid-cols-[minmax(0,747fr)_minmax(0,533fr)] lg:gap-16">
            <h1 className="rise font-display t-hero" style={{ ['--i' as string]: 1 }}>Every lead on their own path</h1>
            <div className="rise pb-3" style={{ ['--i' as string]: 3 }}>
              <p className="max-w-[500px] text-[17.28px] font-medium leading-[1.55] text-white">Build a sequence once. NiansMail runs it separately for each lead, stops it when they reply, and never emails someone who has opted out.</p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/signup" className="inline-flex h-[52px] items-center gap-2 rounded-full bg-white px-7 text-base font-semibold tracking-[-0.005em] text-[#0d0d0e] shadow-lift transition-transform duration-200 hover:scale-[1.03] active:scale-95">Get started<ArrowRight className="size-4" aria-hidden /></Link>
                <a href="#how-it-works" className="inline-flex h-[52px] items-center rounded-full border border-white/35 bg-white/5 px-7 text-base font-medium backdrop-blur-sm transition-[background-color,transform] duration-200 hover:bg-white/15 active:scale-95">See how it works</a>
              </div>
            </div>
          </div>
        </div>
      </section>

      <main>
        <div className="rise relative z-10 mx-auto -mt-44 max-w-[1456px] px-5 sm:px-12" style={{ ['--i' as string]: 4 }}><ProductMock /></div>
        <section id="how-it-works" className="mx-auto max-w-[1456px] px-5 pt-[clamp(80px,9vw,140px)] sm:px-12">
          <Reveal><h2 className="max-w-2xl font-display t-h2">From an empty workspace to a running campaign</h2></Reveal>
          <ol className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map(({ icon: Icon, title, text }, i) => (
              <Reveal key={title} delay={i}>
                <li className="h-full rounded-xl border border-line bg-surface p-5 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lift">
                  <div className="flex items-center justify-between">
                    <span className="grid size-10 place-items-center rounded-lg bg-brand-50 text-brand-700"><Icon className="size-5" aria-hidden /></span>
                    <span className="font-display text-3xl text-ink-3">{i + 1}</span>
                  </div>
                  <h3 className="mt-5 font-semibold">{title}</h3>
                  <p className="mt-1.5 text-sm text-ink-2">{text}</p>
                </li>
              </Reveal>
            ))}
          </ol>
        </section>

        <section className="mt-[clamp(80px,9vw,140px)] border-y border-line bg-surface">
          <div className="mx-auto grid max-w-[1456px] items-center gap-12 px-5 py-[clamp(80px,9vw,140px)] sm:px-12 lg:grid-cols-2">
            <Reveal>
              <h2 className="font-display t-h2">When a lead replies, everything queued for them stops</h2>
              <p className="mt-5 max-w-md text-ink-2">Most tools check who to email once, when a lead joins. NiansMail checks again at the moment each message would send. A reply, bounce, complaint or unsubscribe cancels future steps, even ones already scheduled.</p>
            </Reveal>
            <Reveal delay={2}><EngineTimeline /></Reveal>
          </div>
        </section>

        <section id="features" className="mx-auto max-w-[1456px] px-5 pt-[clamp(80px,9vw,140px)] sm:px-12">
          <Reveal>
            <SectionIntro
              title="One engine. Every lead on their own path."
              text="Most tools treat a campaign as one big send. NiansMail gives each lead their own state, schedule and history, so one failure never touches the rest."
              action={<Link href="/signup" className="inline-flex h-12 items-center rounded-full border border-line-strong bg-surface px-6 text-base font-semibold shadow-card transition-[transform,border-color] hover:border-ink-3 active:scale-95">Get started</Link>}
            />
          </Reveal>
          <div className="mt-14 grid grid-cols-[minmax(0,1fr)] gap-6 md:grid-cols-[repeat(3,minmax(0,1fr))]">
            <Reveal delay={0}><FeatureCard vis="vis-mauve" clip title="A builder anyone can read" text="Vertical steps, waits and if/else lanes show exactly what each lead will receive and when."><SequencePanel /></FeatureCard></Reveal>
            <Reveal delay={1}><FeatureCard vis="vis-violet" clip title="Every lead has a timeline" text="Open any lead to see what was sent, what they did, and why the sequence is where it is."><TimelinePanel /></FeatureCard></Reveal>
            <Reveal delay={2}><FeatureCard vis="vis-dusk" clip title="Every reply, one inbox" text="Email, WhatsApp and SMS replies land together, and each one stops that lead’s sequence."><InboxPanel /></FeatureCard></Reveal>
          </div>
        </section>

        <section id="limits" className="mx-auto max-w-[1456px] px-5 pt-[clamp(80px,9vw,140px)] sm:px-12">
          <Reveal><h2 className="max-w-[760px] font-display t-h2">Set limits. Send safely. See the truth.</h2></Reveal>
          <div className="mt-14 grid grid-cols-[minmax(0,1fr)] gap-6 md:grid-cols-[repeat(3,minmax(0,1fr))]">
            <Reveal delay={0}><FeatureCard vis="vis-indigo" title="Limits you set" text="Daily caps per mailbox, sending windows in the lead’s time zone, and health from your own bounce rates."><CapacityPanel /></FeatureCard></Reveal>
            <Reveal delay={1}><FeatureCard vis="vis-night" title="Checked before every send" text="Suppression, bounces, limits and variables are checked at the moment of sending, not just when a lead joins."><ChecksPanel /></FeatureCard></Reveal>
            <Reveal delay={2}><FeatureCard vis="vis-aurora" title="Numbers that say how they are known" text="Every metric is labelled provider-confirmed, tracked or estimated, so you know what to trust."><NumbersPanel /></FeatureCard></Reveal>
          </div>
        </section>

        <section id="compare" className="mx-auto max-w-[1456px] px-5 pt-[clamp(80px,9vw,140px)] sm:px-12">
          <Reveal>
            <SectionIntro
              title="Sending is easy. Sending safely isn’t."
              text="See what happens when things change after you press start."
              action={<Link href="/signup" className="inline-flex h-12 items-center gap-2 rounded-full bg-brand-600 px-6 text-base font-semibold text-white shadow-lift transition-[transform,background-color] hover:bg-brand-700 active:scale-95">Get started<ArrowRight className="size-4" aria-hidden /></Link>}
            />
          </Reveal>
          <div className="mt-12"><Reveal><Comparison /></Reveal></div>
        </section>

        <section id="faq" className="mx-auto max-w-3xl px-5 pt-[clamp(80px,9vw,140px)] sm:px-8">
          <Reveal><h2 className="font-display t-h2">Straight answers</h2></Reveal>
          <div className="mt-8 divide-y divide-line rounded-xl border border-line bg-surface shadow-card">
            {FAQ.map(({ q, a }) => (
              <details key={q} className="group px-5 py-4 open:bg-canvas/60">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium marker:hidden [&::-webkit-details-marker]:hidden">
                  {q}
                  <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full border border-line text-ink-2 transition-transform duration-200 group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 max-w-2xl text-ink-2">{a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-[1456px] px-5 pb-24 pt-[clamp(80px,9vw,140px)] sm:px-12">
          <div className="hero-glow grain relative overflow-hidden rounded-3xl px-8 py-16 text-center text-white sm:py-24">
            <div aria-hidden className="hero-grid absolute inset-0" />
            <div className="relative">
              <h2 className="mx-auto max-w-2xl font-display t-h2">Build your first sequence</h2>
              <p className="mx-auto mt-4 max-w-md text-white/80">Start with one email and one wait. Add branches when you need them.</p>
              <Link href="/signup" className="mt-8 inline-flex h-12 items-center gap-2 rounded-full bg-white px-6 text-base font-semibold text-[#2a1b7a] shadow-lift transition-transform hover:scale-[1.03] active:scale-95">Get started<ArrowRight className="size-4" aria-hidden /></Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </>
  );
}
