'use client';

import { forgotPasswordSchema, loginSchema, passwordStrength, resetPasswordSchema, signupSchema, type MeResponse } from '@niansmail/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import type { ZodTypeAny, z } from 'zod';
import { Button } from '@/components/ui/button';
import { FormField, PasswordField } from '@/components/ui/form-field';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';

type Errors = Record<string, string>;

function validate(schema: ZodTypeAny, values: Record<string, string>): Errors {
  const r = schema.safeParse(values);
  if (r.success) return {};
  const out: Errors = {};
  for (const i of r.error.issues) out[String(i.path[0])] ??= i.message;
  return out;
}

/** Shared form state: validate with the shared schema, show errors per field, surface server errors. */
export function useForm<S extends ZodTypeAny>(schema: S, initial: Record<string, string>) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = { ...values, [k]: e.target.value };
    setValues(next);
    if (touched[k] || Object.keys(errors).length) setErrors(validate(schema, next));
  };
  /** Updates several fields in one state change (calling `set` twice in a row would overwrite the first with stale values). */
  const patch = (p: Record<string, string>) => {
    const next = { ...values, ...p };
    setValues(next);
    if (Object.keys(errors).length || Object.keys(p).some((k) => touched[k])) setErrors(validate(schema, next));
  };
  const blur = (k: string) => () => { setTouched((t) => ({ ...t, [k]: true })); setErrors(validate(schema, values)); };
  const err = (k: string) => (touched[k] ? errors[k] : undefined);
  const focusFirstError = () => requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());

  const submit = (action: (v: z.infer<S>, helpers: { fieldError: (k: string, m: string) => void }) => Promise<void>) => async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const errs = validate(schema, values);
    setErrors(errs);
    setTouched(Object.fromEntries(Object.keys(values).map((k) => [k, true])));
    setFormError(null);
    if (Object.keys(errs).length) { focusFirstError(); return; }
    setSubmitting(true);
    try {
      await action(schema.parse(values), { fieldError: (k, m) => { setErrors((p) => ({ ...p, [k]: m })); setTouched((t) => ({ ...t, [k]: true })); focusFirstError(); } });
    } catch (e2) {
      if (e2 instanceof ApiError && Object.keys(e2.fields).length) { setErrors((p) => ({ ...p, ...e2.fields })); focusFirstError(); }
      else setFormError(e2 instanceof ApiError ? e2.message : 'Something went wrong. Try again.');
    } finally { setSubmitting(false); }
  };
  const reset = (next: Record<string, string> = initial) => { setValues(next); setErrors({}); setTouched({}); setFormError(null); };
  return { values, set, patch, blur, err, submit, formError, submitting, reset };
}

const FormError = ({ message }: { message: string | null }) =>
  message ? <p role="alert" className="pop-in rounded-lg border border-danger/30 bg-danger-bg p-3 text-sm text-danger">{message}</p> : null;

function useAfterAuth(next: string) {
  const router = useRouter();
  // New accounts with no workspace go to onboarding, unless they are heading somewhere specific (e.g. an invitation).
  return (me: MeResponse) => { router.replace(next === '/dashboard' && me.workspaces.length === 0 ? '/onboarding' : next); router.refresh(); };
}

export function LoginForm({ next }: { next: string }) {
  const f = useForm(loginSchema, { email: '', password: '' });
  const after = useAfterAuth(next);
  const q = next !== '/dashboard' ? `?next=${encodeURIComponent(next)}` : '';
  return (
    <form onSubmit={f.submit(async (v) => after(await api<MeResponse>('/auth/login', { body: v })))} noValidate className="grid gap-4">
      <FormField label="Email" type="email" autoComplete="email" inputMode="email" placeholder="name@company.com" value={f.values.email!} onChange={f.set('email')} onBlur={f.blur('email')} error={f.err('email')} />
      <div>
        <PasswordField label="Password" autoComplete="current-password" value={f.values.password!} onChange={f.set('password')} onBlur={f.blur('password')} error={f.err('password')} />
        <p className="mt-2 text-right text-sm"><Link href="/forgot-password" className="font-medium text-brand-700 underline-offset-2 hover:underline">Forgot password?</Link></p>
      </div>
      <FormError message={f.formError} />
      <Button type="submit" size="lg" className="mt-1 w-full" disabled={f.submitting}>{f.submitting ? 'Logging in…' : 'Log in'}</Button>
      <p className="text-center text-sm text-ink-2">New to NiansMail? <Link href={`/signup${q}`} className="font-medium text-brand-700 underline-offset-2 hover:underline">Create an account</Link></p>
    </form>
  );
}

const BAR = ['bg-danger', 'bg-warn', 'bg-info', 'bg-ok'];

export function StrengthMeter({ password }: { password: string }) {
  const strength = passwordStrength(password);
  if (!password) return null;
  return (
    <div className="mt-2.5" aria-live="polite">
      <div className="flex gap-1" aria-hidden>
        {[0, 1, 2, 3].map((i) => <span key={i} className={cn('h-1 flex-1 rounded-full transition-colors duration-300', i < strength.score ? BAR[strength.score - 1] : 'bg-sunken')} />)}
      </div>
      <p className="mt-1.5 text-xs text-ink-2">Password strength: {strength.label}</p>
    </div>
  );
}

export function SignupForm({ next }: { next: string }) {
  const f = useForm(signupSchema, { name: '', email: '', password: '' });
  const after = useAfterAuth(next);
  const q = next !== '/dashboard' ? `?next=${encodeURIComponent(next)}` : '';
  return (
    <form onSubmit={f.submit(async (v, h) => {
      try { after(await api<MeResponse>('/auth/register', { body: v })); }
      catch (e) { if (e instanceof ApiError && e.status === 409) h.fieldError('email', e.message); else throw e; }
    })} noValidate className="grid gap-4">
      <FormField label="Full name" autoComplete="name" placeholder="Ada Lovelace" value={f.values.name!} onChange={f.set('name')} onBlur={f.blur('name')} error={f.err('name')} />
      <FormField label="Work email" type="email" autoComplete="email" inputMode="email" placeholder="name@company.com" value={f.values.email!} onChange={f.set('email')} onBlur={f.blur('email')} error={f.err('email')} />
      <div>
        <PasswordField label="Password" autoComplete="new-password" hint="Use at least 10 characters." value={f.values.password!} onChange={f.set('password')} onBlur={f.blur('password')} error={f.err('password')} />
        <StrengthMeter password={f.values.password!} />
      </div>
      <FormError message={f.formError} />
      <Button type="submit" size="lg" className="mt-1 w-full" disabled={f.submitting}>{f.submitting ? 'Creating account…' : 'Create account'}</Button>
      <p className="text-center text-sm text-ink-2">Already have an account? <Link href={`/login${q}`} className="font-medium text-brand-700 underline-offset-2 hover:underline">Log in</Link></p>
    </form>
  );
}

export function ForgotPasswordForm() {
  const f = useForm(forgotPasswordSchema, { email: '' });
  const [sent, setSent] = useState<string | null>(null);
  if (sent) return (
    <div role="status" className="pop-in rounded-lg border border-line bg-surface p-4 text-sm shadow-card">
      <p className="font-semibold">Check your email</p>
      <p className="mt-1 text-ink-2">If an account exists for {sent}, we sent a link to choose a new password. It works for 1 hour.</p>
      <Link href="/login" className="mt-4 inline-block font-medium text-brand-700 underline-offset-2 hover:underline">Back to log in</Link>
    </div>
  );
  return (
    <form onSubmit={f.submit(async (v) => { await api('/auth/forgot-password', { body: v }); setSent(v.email); })} noValidate className="grid gap-4">
      <FormField label="Email" type="email" autoComplete="email" inputMode="email" placeholder="name@company.com" value={f.values.email!} onChange={f.set('email')} onBlur={f.blur('email')} error={f.err('email')} />
      <FormError message={f.formError} />
      <Button type="submit" size="lg" className="w-full" disabled={f.submitting}>{f.submitting ? 'Sending…' : 'Send reset link'}</Button>
      <p className="text-center text-sm text-ink-2"><Link href="/login" className="font-medium text-brand-700 underline-offset-2 hover:underline">Back to log in</Link></p>
    </form>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const f = useForm(resetPasswordSchema.pick({ password: true }), { password: '' });
  const [done, setDone] = useState(false);
  if (done) return (
    <div role="status" className="pop-in rounded-lg border border-line bg-surface p-4 text-sm shadow-card">
      <p className="font-semibold">Password changed</p>
      <p className="mt-1 text-ink-2">You were logged out everywhere. Log in with your new password.</p>
      <Link href="/login" className="mt-4 inline-block font-medium text-brand-700 underline-offset-2 hover:underline">Go to log in</Link>
    </div>
  );
  return (
    <form onSubmit={f.submit(async (v) => { await api('/auth/reset-password', { body: { token, password: v.password } }); setDone(true); })} noValidate className="grid gap-4">
      <div>
        <PasswordField label="New password" autoComplete="new-password" hint="Use at least 10 characters." value={f.values.password!} onChange={f.set('password')} onBlur={f.blur('password')} error={f.err('password')} />
        <StrengthMeter password={f.values.password!} />
      </div>
      <FormError message={f.formError} />
      <Button type="submit" size="lg" className="w-full" disabled={f.submitting}>{f.submitting ? 'Saving…' : 'Change password'}</Button>
    </form>
  );
}
