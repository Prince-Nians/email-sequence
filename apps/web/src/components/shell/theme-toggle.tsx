'use client';

import { Moon, Sun } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { cn } from '@/lib/cn';

type Theme = 'light' | 'dark';

/** The source of truth is <html data-theme>, set before paint by the inline script in layout. */
function subscribe(cb: () => void) {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => mo.disconnect();
}
const read = (): Theme => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

/** Light is the default for everyone; a visitor's choice is remembered per browser (localStorage), never sent anywhere. */
export function useTheme() {
  const theme = useSyncExternalStore(subscribe, read, () => null);
  const toggle = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch { /* storage unavailable: still applies for this visit */ }
  };
  return { theme, toggle };
}

/** Full-width row for the app sidebar. */
export function ThemeToggle() {
  const { theme, toggle } = useTheme();
  return (
    <button type="button" onClick={toggle} disabled={theme === null}
      className="flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-sm font-medium text-ink-2 transition-colors hover:bg-sunken hover:text-ink">
      {theme === 'dark' ? <Sun className="size-[15px]" aria-hidden /> : <Moon className="size-[15px]" aria-hidden />}
      {theme === 'dark' ? 'Light theme' : 'Dark theme'}
    </button>
  );
}

/** Compact icon button for headers. It inherits the header's text colour so it works on the hero and on the scrolled pill. */
export function ThemeIconButton({ className }: { className?: string }) {
  const { theme, toggle } = useTheme();
  const dark = theme === 'dark';
  return (
    <button type="button" onClick={toggle} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} title={dark ? 'Light theme' : 'Dark theme'}
      className={cn('grid size-9 place-items-center rounded-full transition-[opacity,background-color,transform] duration-200 active:scale-90', className)}>
      {dark ? <Sun className="size-[18px]" aria-hidden /> : <Moon className="size-[18px]" aria-hidden />}
    </button>
  );
}
