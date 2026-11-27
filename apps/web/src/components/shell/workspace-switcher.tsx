'use client';

import { Check, ChevronsUpDown, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { useMe } from '@/components/session/me-provider';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';

export function WorkspaceSwitcher() {
  const me = useMe();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const active = me.workspaces.find((w) => w.id === me.activeWorkspaceId) ?? me.workspaces[0]!;

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  const choose = async (wsId: string) => {
    if (wsId === active.id) { setOpen(false); return; }
    setBusy(wsId);
    try { await api(`/workspaces/${wsId}/switch`, { method: 'POST' }); router.refresh(); } finally { setBusy(null); setOpen(false); }
  };

  return (
    <div ref={ref} className="relative mt-3">
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 rounded-md border border-line px-2.5 py-2 text-left transition-colors hover:border-line-strong hover:bg-canvas">
        <span className="grid size-6 shrink-0 place-items-center rounded-md bg-linear-to-br from-brand-500 to-brand-700 text-[11px] font-semibold text-white">{active.name.charAt(0).toUpperCase()}</span>
        <span className="min-w-0 flex-1 text-sm">
          <span className="block truncate font-medium leading-tight">{active.name}</span>
          <span className="block text-xs capitalize leading-tight text-ink-3">{active.role}</span>
        </span>
        <ChevronsUpDown className="size-3.5 shrink-0 text-ink-3" aria-hidden />
      </button>
      {open && (
        <div id={id} role="menu" className="pop-in absolute left-0 right-0 top-full z-40 mt-1.5 rounded-lg border border-line bg-surface p-1.5 shadow-pop">
          <p className="px-2 py-1 text-xs font-medium text-ink-3">Workspaces</p>
          {me.workspaces.map((w) => (
            <button key={w.id} type="button" role="menuitemradio" aria-checked={w.id === active.id} onClick={() => choose(w.id)} disabled={busy !== null}
              className={cn('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-sunken', w.id === active.id && 'font-medium')}>
              <span className="grid size-5 place-items-center rounded bg-brand-50 text-[10px] font-semibold text-brand-700">{w.name.charAt(0).toUpperCase()}</span>
              <span className="min-w-0 flex-1 truncate">{w.name}</span>
              {w.id === active.id && <Check className="size-3.5 text-brand-700" aria-hidden />}
            </button>
          ))}
          <Link href="/onboarding?new=1" onClick={() => setOpen(false)} role="menuitem" className="mt-1 flex items-center gap-2 rounded-md border-t border-line px-2 pt-2.5 pb-1.5 text-sm text-ink-2 hover:text-ink">
            <Plus className="size-3.5" aria-hidden />Create workspace
          </Link>
        </div>
      )}
    </div>
  );
}
