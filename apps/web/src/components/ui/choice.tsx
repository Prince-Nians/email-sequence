import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/** A radio-style card. Wrap a set in role="radiogroup" with an accessible label. */
export function Choice({ selected, onSelect, title, text, icon, className }: { selected: boolean; onSelect: () => void; title: string; text?: string; icon?: ReactNode; className?: string }) {
  return (
    <button type="button" role="radio" aria-checked={selected} onClick={onSelect}
      className={cn('flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left transition-[border-color,background-color,box-shadow] duration-150',
        selected ? 'border-brand-500 bg-brand-50 shadow-[0_0_0_3px_rgb(106_77_240/0.12)]' : 'border-line-strong bg-surface hover:border-ink-3', className)}>
      {icon && <span className={cn('grid size-8 shrink-0 place-items-center rounded-lg', selected ? 'bg-brand-600 text-white' : 'bg-sunken text-ink-2')}>{icon}</span>}
      <span className="min-w-0"><span className="block font-medium">{title}</span>{text && <span className="block text-sm text-ink-2">{text}</span>}</span>
    </button>
  );
}
