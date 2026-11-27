'use client';

import { CornerDownLeft, Moon, PlusCircle, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { ALL_NAV } from '@/lib/nav';

interface Command { id: string; label: string; hint: string; icon: React.ComponentType<{ className?: string }>; run: () => void }

/** ⌘K / Ctrl+K. Every entry does something real: jump to a screen, start a campaign, switch theme. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const go = useCallback((href: string) => { onClose(); router.push(href); }, [onClose, router]);
  const commands: Command[] = useMemo(() => [
    { id: 'new', label: 'Create campaign', hint: 'Action', icon: PlusCircle, run: () => go('/campaigns/new') },
    ...ALL_NAV.map((n) => ({ id: n.href, label: n.label, hint: 'Go to', icon: n.icon, run: () => go(n.href) })),
    { id: 'theme', label: 'Switch theme', hint: 'Action', icon: Moon,
      run: () => { const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = next; try { localStorage.setItem('theme', next); } catch { /* per-visit only */ } onClose(); } },
  ], [go, onClose]);

  const results = commands.filter((c) => c.label.toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  const reset = () => { setQuery(''); setActive(0); onClose(); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    if (e.key === 'Enter') { e.preventDefault(); results[active]?.run(); }
  };

  return (
    <dialog ref={ref} onClose={reset} onClick={(e) => e.target === ref.current && reset()} aria-label="Command palette"
      className="mx-auto mt-[14vh] mb-auto w-[min(560px,calc(100vw-2rem))] overflow-hidden rounded-xl border border-line bg-surface p-0 text-ink shadow-pop backdrop:bg-black/40">
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Search className="size-4 text-ink-3" aria-hidden />
        <input autoFocus value={query} onChange={(e) => { setQuery(e.target.value); setActive(0); }} onKeyDown={onKey}
          role="combobox" aria-expanded aria-controls="cmd-list" aria-activedescendant={results[active] ? `cmd-${results[active].id}` : undefined}
          placeholder="Search or jump to…" className="h-12 flex-1 bg-transparent text-base placeholder:text-ink-3 focus:outline-none" />
        <kbd className="rounded border border-line px-1.5 py-0.5 text-xs text-ink-3">Esc</kbd>
      </div>
      <ul id="cmd-list" role="listbox" className="max-h-80 overflow-y-auto p-2">
        {results.length === 0 && <li className="px-3 py-6 text-center text-sm text-ink-2">Nothing matches “{query}”. Try a screen name like Campaigns.</li>}
        {results.map((c, i) => (
          <li key={c.id} id={`cmd-${c.id}`} role="option" aria-selected={i === active} onMouseMove={() => setActive(i)} onClick={c.run}
            className={cn('flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm', i === active ? 'bg-brand-50 text-brand-700' : 'text-ink-2')}>
            <c.icon className="size-4" />
            <span className="flex-1 font-medium">{c.label}</span>
            <span className="text-xs text-ink-3">{c.hint}</span>
            {i === active && <CornerDownLeft className="size-3.5" aria-hidden />}
          </li>
        ))}
      </ul>
    </dialog>
  );
}

export function useCommandShortcut(toggle: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); toggle(); } };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [toggle]);
}
