import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/** Icon tile with soft pulsing rings and a gentle float: calm, not busy. */
export function IconTile({ icon: Icon, size = 'md' }: { icon: LucideIcon; size?: 'md' | 'lg' }) {
  const box = size === 'lg' ? 'size-14' : 'size-10';
  return (
    <span className={`relative grid ${box} place-items-center`}>
      <span aria-hidden className={`absolute inset-0 rounded-xl border border-brand-500/40`} style={{ animation: 'ring-pulse 2.8s ease-out infinite' }} />
      <span aria-hidden className={`absolute inset-0 rounded-xl border border-brand-500/30`} style={{ animation: 'ring-pulse 2.8s ease-out 1.4s infinite' }} />
      <span className={`float relative grid ${box} place-items-center rounded-xl bg-linear-to-br from-brand-50 to-brand-100 text-brand-700 shadow-card ring-1 ring-brand-500/15`}>
        <Icon className={size === 'lg' ? 'size-6' : 'size-5'} aria-hidden />
      </span>
    </span>
  );
}

export function EmptyState({ icon, title, description, action }: { icon: LucideIcon; title: string; description: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-4 px-5 py-8">
      <IconTile icon={icon} />
      <div className="max-w-md">
        <p className="font-semibold">{title}</p>
        <p className="mt-1 text-sm text-ink-2">{description}</p>
      </div>
      {action}
    </div>
  );
}
