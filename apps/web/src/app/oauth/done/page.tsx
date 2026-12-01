import type { Metadata } from 'next';
import { Suspense } from 'react';
import { DoneView } from './done-view';

export const metadata: Metadata = { title: 'Signing in', robots: { index: false } };

/** Where the Google or Microsoft sign-in window ends up. It tells the page that opened it, then closes. */
export default function OAuthDonePage() {
  return <Suspense fallback={null}><DoneView /></Suspense>;
}
