'use client';

import { Menu, Search, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useState } from 'react';
import { LogoMark } from '@/components/brand/logo';
import { cn } from '@/lib/cn';
import { NAV_GROUPS, type NavItem } from '@/lib/nav';
import { CommandPalette, useCommandShortcut } from './command-palette';
import { ThemeToggle } from './theme-toggle';
import { UserRow } from './user-row';
import { WorkspaceSwitcher } from './workspace-switcher';

function NavLink({ href, label, icon: Icon, onNavigate }: NavItem & { onNavigate: () => void }) {
  const active = usePathname().startsWith(href);
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-sm font-medium transition-colors duration-150',
        active ? 'bg-brand-50 text-brand-700' : 'text-ink-2 hover:bg-sunken hover:text-ink',
      )}
    >
      {active && <span aria-hidden className="pop-in absolute -left-3 top-1.5 h-5 w-[3px] rounded-r-full bg-brand-600" />}
      <Icon className="size-[15px] transition-transform duration-150 group-hover:scale-110" aria-hidden />
      {label}
    </Link>
  );
}

export function Sidebar() {
  const [open, setOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const close = () => setOpen(false);
  const togglePalette = useCallback(() => setPalette((p) => !p), []);
  useCommandShortcut(togglePalette);

  return (
    <>
      <button type="button" aria-label={open ? 'Close navigation' : 'Open navigation'} aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className="fixed left-3 top-3 z-40 grid size-9 place-items-center rounded-md border border-line bg-surface shadow-card lg:hidden">
        {open ? <X className="size-4" /> : <Menu className="size-4" />}
      </button>
      <aside className={cn('fixed inset-y-0 left-0 z-30 flex w-56 flex-col overflow-y-auto border-r border-line bg-surface px-3 py-3 transition-transform duration-200 lg:translate-x-0', open ? 'translate-x-0' : '-translate-x-full')}>
        <div className="flex h-9 items-center gap-2.5 px-2 pl-12 lg:pl-2">
          <LogoMark />
          <span className="text-[15px] font-semibold tracking-normal">NiansMail</span>
        </div>
        <button type="button" onClick={() => setPalette(true)}
          className="mt-3 flex h-9 items-center gap-2 rounded-md border border-line bg-canvas px-2.5 text-sm text-ink-3 transition-colors hover:border-line-strong hover:text-ink-2">
          <Search className="size-3.5" aria-hidden />
          <span className="flex-1 truncate whitespace-nowrap text-left">Search…</span>
          <kbd className="rounded border border-line bg-surface px-1.5 text-[11px] font-medium">⌘K</kbd>
        </button>
        <WorkspaceSwitcher />
        <nav aria-label="Main" className="mt-4 flex flex-1 flex-col gap-4">
          {NAV_GROUPS.map((g, i) => (
            <div key={g.label ?? i}>
              {g.label && <p className="mb-1 px-2.5 text-xs font-medium text-ink-3">{g.label}</p>}
              <div className="flex flex-col gap-0.5">{g.items.map((it) => <NavLink key={it.href} {...it} onNavigate={close} />)}</div>
            </div>
          ))}
        </nav>
        <div className="mt-4 grid gap-2 border-t border-line pt-3"><ThemeToggle /><UserRow /></div>
      </aside>
      {open && <div className="fixed inset-0 z-20 bg-black/40 lg:hidden" onClick={close} aria-hidden />}
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
    </>
  );
}
