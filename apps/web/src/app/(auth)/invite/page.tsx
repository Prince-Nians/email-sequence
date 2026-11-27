import type { Metadata } from 'next';
import Link from 'next/link';
import { AcceptInvite } from '@/features/auth/accept-invite';
import { LogoutButton } from '@/features/auth/logout-button';
import { getMe } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Join a workspace' };
const API_URL = process.env.API_URL ?? 'http://localhost:4000';

interface Preview { workspaceName: string; role: string; email: string }

async function preview(token: string): Promise<Preview | null> {
  const res = await fetch(`${API_URL}/api/v1/invitations/preview?token=${encodeURIComponent(token)}`, { cache: 'no-store' });
  return res.ok ? ((await res.json()) as { data: Preview }).data : null;
}

export default async function InvitePage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = (await searchParams).token ?? '';
  const inv = token ? await preview(token) : null;
  const me = await getMe();
  const next = `/invite?token=${encodeURIComponent(token)}`;
  const q = `?next=${encodeURIComponent(next)}`;
  const link = 'font-medium text-brand-700 underline-offset-2 hover:underline';

  if (!inv) return (
    <div className="rise">
      <h1 className="font-display t-h4">This invitation is not valid</h1>
      <p className="mt-3 text-ink-2">It may have expired, been used already, or been cancelled. Ask the person who invited you to send a new one.</p>
      <p className="mt-6 text-sm"><Link href="/login" className={link}>Go to log in</Link></p>
    </div>
  );

  return (
    <div className="rise">
      <h1 className="font-display t-h4">Join {inv.workspaceName}</h1>
      <p className="mb-8 mt-2 text-ink-2">You were invited as {inv.role === 'admin' ? 'an' : 'a'} <span className="font-medium text-ink">{inv.role}</span> using {inv.email}.</p>
      {!me && (
        <div className="grid gap-3">
          <Link href={`/signup${q}`} className="inline-flex h-11 items-center justify-center rounded-md bg-ink px-5 font-medium text-canvas">Create an account to join</Link>
          <p className="text-center text-sm text-ink-2">Already have an account? <Link href={`/login${q}`} className={link}>Log in</Link></p>
          <p className="text-center text-xs text-ink-3">Use the email address {inv.email}. Invitations only work for the address they were sent to.</p>
        </div>
      )}
      {me && me.user.email === inv.email && <AcceptInvite token={token} />}
      {me && me.user.email !== inv.email && (
        <div className="grid gap-3 rounded-lg border border-warn/30 bg-warn-bg p-4 text-sm text-warn">
          <p>You are logged in as {me.user.email}, but this invitation is for {inv.email}. Log out and use that account to join.</p>
          <div><LogoutButton /></div>
        </div>
      )}
    </div>
  );
}
