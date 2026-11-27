import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { LoginForm } from '@/features/auth/forms';
import { safeNext } from '@/lib/api';
import { getMeIfReachable } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Log in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  if (await getMeIfReachable()) redirect(next);
  return (
    <div className="rise">
      <h1 className="font-display t-h4">Welcome back</h1>
      <p className="mb-8 mt-2 text-ink-2">Log in to your workspace.</p>
      <LoginForm next={next} />
    </div>
  );
}
