'use client';

import type { OAuthProvider, OAuthResult } from '@niansmail/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { isOAuthMessage, OAUTH_CHANNEL } from './oauth';

/** The provider's own limit is ten minutes; waiting longer than that is pointless. */
const GIVE_UP_MS = 10 * 60_000;

/**
 * "Continue with Google / Microsoft" in a small sign-in window, so whatever is open here (a half-built campaign, a form) is
 * left alone. The window is opened in the click itself, which is what stops the browser blocking it, and sent to the provider
 * once the server has made the sign-in address. When it is finished the window tells this page through a broadcast channel
 * (not through `window.opener`, which a provider's page can sever) and closes itself.
 */
export function useOAuthSignIn(path: (p?: string) => string, onResult: (r: OAuthResult) => void) {
  const [waiting, setWaiting] = useState<OAuthProvider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const win = useRef<Window | null>(null);
  const handler = useRef(onResult);
  useEffect(() => { handler.current = onResult; });

  useEffect(() => {
    if (!waiting || typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(OAUTH_CHANNEL);
    channel.onmessage = (ev: MessageEvent) => {
      if (!isOAuthMessage(ev.data)) return;
      setWaiting(null);
      handler.current(ev.data.result);
    };
    const giveUp = setTimeout(() => { setWaiting(null); setError('The sign-in took too long, so it was stopped. Try again.'); }, GIVE_UP_MS);
    return () => { channel.close(); clearTimeout(giveUp); };
  }, [waiting]);

  const start = useCallback(async (provider: OAuthProvider) => {
    setError(null);
    if (typeof BroadcastChannel === 'undefined') { setError('This browser cannot finish the sign-in. Connect with an app password instead.'); return; }
    // Opened now, inside the click. Sending it to the provider has to wait for the server's answer.
    const popup = window.open('', 'niansmail-oauth', 'popup=yes,width=520,height=720');
    if (!popup) { setError('Your browser blocked the sign-in window. Allow pop-ups for this site and try again.'); return; }
    // The window goes on to pages we do not control (the provider, and for some accounts a company's own sign-in). Cut its link
    // back to this page so none of them can navigate or script it. Nothing needs the link: the result comes by broadcast.
    popup.opener = null;
    win.current = popup;
    setWaiting(provider);
    try {
      const { url } = await api<{ url: string }>(path(`/oauth/${provider}/start`), { body: {} });
      popup.location.href = url;
    } catch (e) {
      popup.close();
      setWaiting(null);
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
    }
  }, [path]);

  const cancel = useCallback(() => {
    setWaiting(null);
    try { win.current?.close(); } catch { /* already closed */ }
  }, []);

  return { waiting, error, start, cancel, clearError: () => setError(null) };
}
