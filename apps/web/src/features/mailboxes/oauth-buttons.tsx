'use client';

import { OAUTH_PROVIDER_LABEL, type OAuthAvailability, type OAuthProvider } from '@niansmail/shared';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';

/** The four-colour G. Brand marks are drawn as the providers publish them, not recoloured. */
export function GoogleMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.1 5.5c4.3-4 6.8-9.9 6.8-16.9z" />
      <path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-2.9-.8-4.7s.3-3.3.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.1-5.5c-2 1.3-4.5 2.2-8.8 2.2-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}

/** The four coloured squares. */
export function MicrosoftMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 23 23" className={className} aria-hidden>
      <path fill="#F25022" d="M1 1h10v10H1z" /><path fill="#7FBA00" d="M12 1h10v10H12z" /><path fill="#00A4EF" d="M1 12h10v10H1z" /><path fill="#FFB900" d="M12 12h10v10H12z" />
    </svg>
  );
}

const MARK: Record<OAuthProvider, (p: { className?: string }) => React.ReactElement> = { google: GoogleMark, microsoft: MicrosoftMark };

/**
 * "Continue with Google" and "Continue with Microsoft". A button works only if this server has that provider's credentials;
 * otherwise it is shown greyed out and says so, so it never looks as if it would do something it cannot.
 */
export function OAuthButtons({ availability, waiting, onStart, disabled }: {
  availability: OAuthAvailability | undefined; waiting: OAuthProvider | null; onStart: (p: OAuthProvider) => void; disabled?: boolean;
}) {
  return (
    <div className="grid gap-2">
      {(['google', 'microsoft'] as const).map((p) => {
        const Mark = MARK[p];
        const ready = availability?.[p] === true;
        const busy = waiting === p;
        return (
          <button key={p} type="button" disabled={!ready || waiting !== null || disabled} onClick={() => onStart(p)}
            className={cn('flex h-11 w-full items-center justify-center gap-3 rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium transition-colors',
              ready ? 'hover:bg-sunken active:scale-[0.99]' : 'cursor-not-allowed text-ink-3', (waiting !== null && !busy) && 'opacity-60')}>
            {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Mark className={cn('size-5', !ready && 'opacity-50 grayscale')} />}
            <span>{busy ? `Waiting for ${OAUTH_PROVIDER_LABEL[p]}…` : `Continue with ${OAUTH_PROVIDER_LABEL[p]}`}</span>
            {availability && !ready && <span className="text-xs font-normal text-ink-3">Not set up yet</span>}
          </button>
        );
      })}
    </div>
  );
}
