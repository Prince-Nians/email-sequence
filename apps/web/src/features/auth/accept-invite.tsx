'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { api, ApiError } from '@/lib/api';

export function AcceptInvite({ token }: { token: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const accept = async () => {
    setBusy(true); setError(null);
    try { await api('/invitations/accept', { body: { token } }); router.replace('/dashboard'); router.refresh(); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Something went wrong. Try again.'); setBusy(false); }
  };
  return (
    <div className="grid gap-3">
      <Button size="lg" className="w-full" onClick={accept} disabled={busy}>{busy ? 'Joining…' : 'Accept invitation'}</Button>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}
