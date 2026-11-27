import type { Metadata } from 'next';
import Link from 'next/link';
import { VerifyEmail } from '@/features/auth/verify-email';

export const metadata: Metadata = { title: 'Verify email' };

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = (await searchParams).token;
  return (
    <div className="rise">
      <h1 className="font-display t-h4">Verify your email</h1>
      <div className="mt-6">
        {token ? <VerifyEmail token={token} /> : <p className="text-ink-2">This link is incomplete. <Link href="/dashboard" className="font-medium text-brand-700 underline-offset-2 hover:underline">Log in to request a new one</Link>.</p>}
      </div>
    </div>
  );
}
