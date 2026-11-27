import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SignupForm } from '@/features/auth/forms';
import { safeNext } from '@/lib/api';
import { getMeIfReachable } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Create account' };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  if (await getMeIfReachable()) redirect(next);
  return (
    <div className="rise">
      <h1 className="font-display t-h4">Create your account</h1>
      <p className="mb-8 mt-2 text-ink-2">Start building sequences in minutes.</p>
      <SignupForm next={next} />
    </div>
  );
}
