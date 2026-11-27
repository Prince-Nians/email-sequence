'use client';

import { Moon, Sun } from 'lucide-react';
import { useSyncExternalStore } from 'react';

type Theme = 'light' | 'dark';

/** The source of truth is <html data-theme>, set before paint by the inline script in layout. */
function subscribe(cb: () => void) {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => mo.disconnect();
}
const read = (): Theme => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

/** Light/dark preference is a per-browser convenience, so localStorage is appropriate here. */
export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, read, () => null);

  const toggle = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch { /* storage unavailable: still applies for this visit */ }
  };

  return (
    <button type="button" onClick={toggle} disabled={theme === null}
      className="flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-sm font-medium text-ink-2 transition-colors hover:bg-sunken hover:text-ink">
      {theme === 'dark' ? <Sun className="size-[15px]" aria-hidden /> : <Moon className="size-[15px]" aria-hidden />}
      {theme === 'dark' ? 'Light theme' : 'Dark theme'}
    </button>
  );
}
