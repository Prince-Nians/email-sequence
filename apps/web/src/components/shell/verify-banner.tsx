'use client';

import { MailWarning } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { api, ApiError } from '@/lib/api';

export function VerifyBanner({ email }: { email: string }) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [error, setError] = useState('');
  const resend = async () => {
    setState('sending');
    try { await api('/auth/resend-verification', { method: 'POST' }); setState('sent'); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Something went wrong. Try again.'); setState('error'); }
  };
  return (
    <div role="status" className="mb-6 flex flex-wrap items-center gap-3 rounded-lg border border-warn/30 bg-warn-bg px-4 py-3 text-sm text-warn">
      <MailWarning className="size-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1">
        {state === 'sent' ? `We sent a new link to ${email}.` : state === 'error' ? error : `Verify ${email} to secure your account. Check your inbox for the link.`}
      </p>
      {state !== 'sent' && <Button variant="secondary" size="sm" onClick={resend} disabled={state === 'sending'}>{state === 'sending' ? 'Sending…' : 'Resend email'}</Button>}
    </div>
  );
}
