import type { Metadata } from 'next';
import Link from 'next/link';
import { ResetPasswordForm } from '@/features/auth/forms';

export const metadata: Metadata = { title: 'Choose a new password' };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = (await searchParams).token;
  return (
    <div className="rise">
      <h1 className="font-display t-h4">Choose a new password</h1>
      {token
        ? <><p className="mb-8 mt-2 text-ink-2">You will be logged out everywhere once it changes.</p><ResetPasswordForm token={token} /></>
        : <p className="mt-4 text-ink-2">This link is incomplete. <Link href="/forgot-password" className="font-medium text-brand-700 underline-offset-2 hover:underline">Ask for a new reset link</Link>.</p>}
    </div>
  );
}
