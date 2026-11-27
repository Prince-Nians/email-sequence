'use client';

import { createWorkspaceSchema, type MeResponse, type Onboarding } from '@niansmail/shared';
import { Building2, Check, Crown, Headset, HelpCircle, Mail, Radio, TrendingUp, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Choice } from '@/components/ui/choice';
import { Label, Select } from '@/components/ui/field';
import { FormField } from '@/components/ui/form-field';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';

const STEPS = ['Workspace', 'About you', 'Outreach'] as const;
const INDUSTRIES = ['Software and SaaS', 'Agency or consultancy', 'Recruiting', 'Financial services', 'Healthcare', 'E-commerce', 'Education', 'Other'];
const SIZES = ['1-10', '11-50', '51-200', '201-1000', '1000+'] as const;

type Data = Omit<Onboarding, 'website' | 'industry' | 'companySize'> & { name: string; website: string; industry: string; companySize: string; timezone: string };

export function OnboardingWizard({ first }: { first: boolean }) {
  const router = useRouter();
  const zones = useMemo(() => (typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['UTC']), []);
  const [step, setStep] = useState(0);
  const [data, setData] = useState<Data>(() => ({ name: '', website: '', industry: '', companySize: '', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' }));
  const [nameError, setNameError] = useState<string>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Data>(k: K, v: Data[K]) => setData((d) => ({ ...d, [k]: v }));

  const next = () => {
    if (step === 0) {
      const r = createWorkspaceSchema.shape.name.safeParse(data.name);
      if (!r.success) { setNameError(r.error.issues[0]?.message); requestAnimationFrame(() => document.getElementById('ws-name')?.focus()); return; }
      setNameError(undefined);
    }
    setStep((s) => s + 1);
  };

  const create = async () => {
    setBusy(true); setError(null);
    const { name, timezone, website, industry, companySize, role, outreachFor, teamSize, experience, channels } = data;
    const onboarding = Object.fromEntries(Object.entries({ website, industry, companySize, role, outreachFor, teamSize, experience, channels }).filter(([, v]) => v)) as Onboarding;
    try {
      await api<MeResponse>('/workspaces', { body: { name, timezone, onboarding } });
      router.replace('/dashboard'); router.refresh();
    } catch (e) { setError(e instanceof ApiError ? (Object.values(e.fields)[0] ?? e.message) : 'Something went wrong. Try again.'); setBusy(false); }
  };

  const titles = [
    { h: first ? 'Set up your workspace' : 'Create a workspace', p: 'A workspace holds your leads, mailboxes and campaigns. You can invite your team later.' },
    { h: 'Tell us about yourself', p: 'This helps us show the right things first. You can skip anything.' },
    { h: 'Your outreach', p: 'This shapes your first steps. You can change it any time.' },
  ];

  return (
    <div>
      <ol aria-label="Progress" className="mb-9 flex flex-wrap items-center gap-2 text-sm">
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === step ? 'step' : undefined} className="flex items-center gap-2">
            <span className={cn('flex items-center gap-2 rounded-full border px-3 py-1.5 font-medium transition-colors', i === step ? 'border-brand-500 bg-brand-50 text-brand-700' : i < step ? 'border-transparent text-ink' : 'border-transparent text-ink-3')}>
              <span className={cn('grid size-5 place-items-center rounded-full text-xs', i < step ? 'bg-brand-600 text-white' : i === step ? 'bg-brand-600 text-white' : 'bg-sunken')}>{i < step ? <Check className="size-3" aria-hidden /> : i + 1}</span>{s}
            </span>
            {i < STEPS.length - 1 && <span aria-hidden className="text-ink-3">/</span>}
          </li>
        ))}
      </ol>

      <div key={step} className="rise">
        <h1 className="font-display t-h4">{titles[step]!.h}</h1>
        <p className="mb-7 mt-2 text-ink-2">{titles[step]!.p}</p>

        {step === 0 && (
          <div className="grid gap-4">
            <div className="grid">
              <FormField label="Workspace name" placeholder="Acme Outreach" value={data.name} onChange={(e) => { set('name', e.target.value); if (nameError) setNameError(undefined); }} error={nameError} autoFocus />
            </div>
            <FormField label="Company website (optional)" placeholder="acme.com" value={data.website} onChange={(e) => set('website', e.target.value)} />
            <div className="grid gap-4 sm:grid-cols-2">
              <div><Label htmlFor="ob-industry">Industry</Label><Select id="ob-industry" value={data.industry} onChange={(e) => set('industry', e.target.value)}><option value="">Choose one</option>{INDUSTRIES.map((i) => <option key={i}>{i}</option>)}</Select></div>
              <div><Label htmlFor="ob-size">Company size</Label><Select id="ob-size" value={data.companySize} onChange={(e) => set('companySize', e.target.value)}><option value="">Choose one</option>{SIZES.map((s) => <option key={s} value={s}>{s} people</option>)}</Select></div>
            </div>
            <div><Label htmlFor="ob-tz">Time zone</Label><Select id="ob-tz" value={data.timezone} onChange={(e) => set('timezone', e.target.value)}>{zones.map((z) => <option key={z}>{z}</option>)}</Select><p className="mt-1.5 text-xs text-ink-3">Used as the default for sending hours.</p></div>
          </div>
        )}

        {step === 1 && (
          <div className="grid gap-7">
            <div role="radiogroup" aria-label="What best describes your role?" className="grid gap-2.5">
              <p className="text-sm font-medium">What best describes your role?</p>
              <Choice icon={<Crown className="size-4" />} title="Founder or CEO" selected={data.role === 'founder'} onSelect={() => set('role', 'founder')} />
              <Choice icon={<TrendingUp className="size-4" />} title="Sales, marketing or RevOps leader" selected={data.role === 'sales_leader'} onSelect={() => set('role', 'sales_leader')} />
              <Choice icon={<Headset className="size-4" />} title="SDR or AE" selected={data.role === 'sdr'} onSelect={() => set('role', 'sdr')} />
              <Choice icon={<HelpCircle className="size-4" />} title="Something else" selected={data.role === 'other'} onSelect={() => set('role', 'other')} />
            </div>
            <div role="radiogroup" aria-label="Who are you running outreach for?" className="grid gap-2.5">
              <p className="text-sm font-medium">Who are you running outreach for?</p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <Choice icon={<Building2 className="size-4" />} title="My own company" selected={data.outreachFor === 'own_company'} onSelect={() => set('outreachFor', 'own_company')} />
                <Choice icon={<Users className="size-4" />} title="Clients" text="As an agency" selected={data.outreachFor === 'clients'} onSelect={() => set('outreachFor', 'clients')} />
              </div>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="grid gap-7">
            <div role="radiogroup" aria-label="How many people will use this workspace?" className="grid gap-2.5">
              <p className="text-sm font-medium">How many people will use this workspace?</p>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {(['1-2', '3-10', '11-50', '50+'] as const).map((s) => <Choice key={s} title={s} selected={data.teamSize === s} onSelect={() => set('teamSize', s)} className="justify-center text-center" />)}
              </div>
            </div>
            <div role="radiogroup" aria-label="Outreach experience" className="grid gap-2.5">
              <p className="text-sm font-medium">Outreach experience</p>
              <Choice title="New to outbound" selected={data.experience === 'beginner'} onSelect={() => set('experience', 'beginner')} />
              <Choice title="Some experience" selected={data.experience === 'intermediate'} onSelect={() => set('experience', 'intermediate')} />
              <Choice title="I run outreach regularly" selected={data.experience === 'advanced'} onSelect={() => set('experience', 'advanced')} />
              <Choice title="I manage outreach specialists" selected={data.experience === 'expert'} onSelect={() => set('experience', 'expert')} />
            </div>
            <div role="radiogroup" aria-label="Which channels do you want?" className="grid gap-2.5">
              <p className="text-sm font-medium">Which channels do you want?</p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <Choice icon={<Mail className="size-4" />} title="Email only" selected={data.channels === 'email_only'} onSelect={() => set('channels', 'email_only')} />
                <Choice icon={<Radio className="size-4" />} title="Multichannel" text="Email, LinkedIn tasks, WhatsApp, SMS" selected={data.channels === 'multichannel'} onSelect={() => set('channels', 'multichannel')} />
              </div>
            </div>
          </div>
        )}
      </div>

      {error && <p role="alert" className="pop-in mt-5 rounded-lg border border-danger/30 bg-danger-bg p-3 text-sm text-danger">{error}</p>}
      <div className="mt-9 flex items-center justify-between">
        {step > 0 ? <Button variant="secondary" onClick={() => setStep((s) => s - 1)} disabled={busy}>Back</Button> : <span />}
        {step < STEPS.length - 1
          ? <Button onClick={next}>Continue</Button>
          : <Button onClick={create} disabled={busy}>{busy ? 'Creating…' : 'Create workspace'}</Button>}
      </div>
    </div>
  );
}
