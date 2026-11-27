'use client';

import Link from 'next/link';
import { Button, buttonStyles } from '@/components/ui/button';

/** Shown when a page fails on the server, most often because the API is not reachable. */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-6">
      <div className="max-w-md text-center">
        <h1 className="font-display t-h4">We couldn’t load this page</h1>
        <p className="mt-3 text-ink-2">The NiansMail server isn’t responding right now. Try again in a moment. If it keeps happening, the API may not be running or its address may be set wrong.</p>
        <div className="mt-6 flex justify-center gap-3">
          <Button onClick={reset}>Try again</Button>
          <Link href="/" className={buttonStyles({ variant: 'secondary' })}>Go to the homepage</Link>
        </div>
      </div>
    </main>
  );
}
