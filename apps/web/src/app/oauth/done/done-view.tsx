'use client';

import { OAUTH_PROVIDER_LABEL, type OAuthResult } from '@niansmail/shared';
import { CheckCircle2, CircleAlert } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { api, ApiError } from '@/lib/api';
import { describeNotConnected, isFixedReason, normaliseOAuthResult, OAUTH_CHANNEL, OAUTH_FIXED_REASONS, type OAuthMessage } from '@/features/mailboxes/oauth';

type View = { kind: 'loading' } | { kind: 'result'; result: OAuthResult } | { kind: 'invalid'; text: string };
const INVALID = 'This page is for finishing a sign-in from NiansMail. Close this window and start again from the mailbox screen.';

/**
 * Shows how a Google or Microsoft sign-in ended. The address carries only a signed value (or a fixed reason), and the wording
 * comes from the server, which hands it back only to the person the sign-in was for. So a link made up by someone else can
 * show nothing and tells no other window anything.
 */
export function DoneView() {
  const params = useSearchParams();
  const token = params.get('r');
  const reason = params.get('e');
  const [fetched, setFetched] = useState<View>({ kind: 'loading' });

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api<unknown>(`/oauth/result?r=${encodeURIComponent(token)}`)
      .then((data) => {
        const result = normaliseOAuthResult(data);
        if (!cancelled) setFetched(result ? { kind: 'result', result } : { kind: 'invalid', text: INVALID });
      })
      .catch((e) => { if (!cancelled) setFetched({ kind: 'invalid', text: e instanceof ApiError && e.status === 401 ? OAUTH_FIXED_REASONS.session : INVALID }); });
    return () => { cancelled = true; };
  }, [token]);

  const view: View = isFixedReason(reason) ? { kind: 'invalid', text: OAUTH_FIXED_REASONS[reason] } : token ? fetched : { kind: 'invalid', text: INVALID };
  const result = view.kind === 'result' ? view.result : null;
  const ok = result?.status === 'connected';

  // Only a result the server vouched for is passed to the window that opened this one. A finished sign-in closes itself;
  // a problem stays on screen so it can be read.
  useEffect(() => {
    if (!result) return;
    try {
      const channel = new BroadcastChannel(OAUTH_CHANNEL);
      channel.postMessage({ type: 'oauth-result', result } satisfies OAuthMessage);
      channel.close();
    } catch { /* no channel: the page that opened this window keeps waiting, and the person can close this one */ }
    const timer = result.status === 'connected' ? setTimeout(() => window.close(), 900) : undefined;
    return () => clearTimeout(timer);
  }, [result]);

  if (view.kind === 'loading') return <main className="grid min-h-dvh place-items-center text-sm text-ink-3" aria-busy>Finishing the sign-in…</main>;
  return (
    <main className="mx-auto grid min-h-dvh max-w-sm place-items-center px-4 text-center">
      <div>
        <span className={`mx-auto grid size-12 place-items-center rounded-full ${ok ? 'bg-ok-bg text-ok' : 'bg-warn-bg text-warn'}`}>
          {ok ? <CheckCircle2 className="size-6" aria-hidden /> : <CircleAlert className="size-6" aria-hidden />}
        </span>
        <h1 className="mt-4 font-display t-h5">
          {ok ? `Connected${result?.provider ? ` with ${OAUTH_PROVIDER_LABEL[result.provider]}` : ''}` : result?.status === 'denied' ? 'Nothing was connected' : 'Could not connect'}
        </h1>
        <p className="mt-2 text-sm text-ink-2" role="status">{result ? (ok ? `${result.email ?? 'Your mailbox'} is ready. This window will close.` : describeNotConnected(result)) : view.kind === 'invalid' ? view.text : ''}</p>
        <Button className="mt-5" variant={ok ? 'ghost' : 'secondary'} onClick={() => window.close()}>Close this window</Button>
      </div>
    </main>
  );
}
