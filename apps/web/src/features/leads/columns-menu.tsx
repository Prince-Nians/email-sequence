'use client';

import { Columns3 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { LeadColumn } from './columns';

/** Which columns the table shows. The name always stays. Closes on an outside click and on Escape. */
export function ColumnsMenu({ columns, hidden, onChange }: { columns: LeadColumn[]; hidden: Set<string>; onChange: (next: Set<string>) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  const shown = columns.filter((c) => c.id === 'name' || !hidden.has(c.id)).length;
  const toggle = (colId: string) => { const next = new Set(hidden); if (next.has(colId)) next.delete(colId); else next.add(colId); onChange(next); };
  // "Basics": the name, plus email, company and status.
  const onlyBasics = () => onChange(new Set(columns.map((c) => c.id).filter((c) => !['name', 'email', 'company', 'status'].includes(c))));

  return (
    <div ref={ref} className="relative">
      <Button variant="secondary" aria-haspopup="dialog" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <Columns3 className="size-4" aria-hidden />Columns <span className="text-xs text-ink-3">{shown}/{columns.length}</span>
      </Button>
      {open && (
        <div id={id} role="dialog" aria-label="Choose columns" className="pop-in absolute left-0 top-full z-30 mt-1 w-64 max-w-[calc(100vw-2rem)] rounded-lg border border-line bg-surface p-2 shadow-pop sm:left-auto sm:right-0">
          <div className="flex items-center justify-between gap-2 px-1.5 pb-2">
            <button type="button" onClick={() => onChange(new Set())} className="text-sm font-medium text-brand-700 hover:underline">Show all</button>
            <button type="button" onClick={onlyBasics} className="text-sm text-ink-2 hover:text-ink">Basics only</button>
          </div>
          <ul className="max-h-80 overflow-y-auto border-t border-line pt-1">
            {columns.map((c) => (
              <li key={c.id}>
                <label className="flex cursor-pointer items-center gap-2.5 rounded-md px-1.5 py-1.5 text-sm hover:bg-sunken">
                  <input type="checkbox" checked={c.id === 'name' || !hidden.has(c.id)} disabled={c.id === 'name'} onChange={() => toggle(c.id)} className="size-4 accent-[var(--color-brand-600)]" />
                  <span className="min-w-0 flex-1 truncate">{c.label}</span>
                  {c.id === 'name' && <span className="text-xs text-ink-3">always</span>}
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
