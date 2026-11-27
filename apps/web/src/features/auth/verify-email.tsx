'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';

type State = { kind: 'working' } | { kind: 'done' } | { kind: 'failed'; message: string };

export function VerifyEmail({ token }: { token: string }) {
  const [state, setState] = useState<State>({ kind: 'working' });
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return; // StrictMode runs effects twice; a token is single-use
    started.current = true;
    api('/auth/verify-email', { body: { token } })
      .then(() => setState({ kind: 'done' }))
      .catch((e) => setState({ kind: 'failed', message: e instanceof ApiError ? e.message : 'Something went wrong. Try again.' }));
  }, [token]);

  if (state.kind === 'working') return <p role="status" className="text-ink-2">Verifying your email…</p>;
  if (state.kind === 'done') return (
    <div role="status" className="pop-in rounded-lg border border-line bg-surface p-4 shadow-card">
      <p className="font-semibold">Email verified</p>
      <p className="mt-1 text-sm text-ink-2">Thanks. Your address is confirmed.</p>
      <Link href="/dashboard" className="mt-4 inline-block text-sm font-medium text-brand-700 underline-offset-2 hover:underline">Go to your dashboard</Link>
    </div>
  );
  return (
    <div role="alert" className="pop-in rounded-lg border border-danger/30 bg-danger-bg p-4 text-sm text-danger">
      <p className="font-semibold">We could not verify this link</p>
      <p className="mt-1">{state.message}</p>
      <Link href="/dashboard" className="mt-3 inline-block font-medium underline underline-offset-2">Log in to request a new one</Link>
    </div>
  );
}
