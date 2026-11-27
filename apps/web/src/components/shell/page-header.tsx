import type { ReactNode } from 'react';

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-display t-h4">{title}</h1>
        {description && <p className="mt-1.5 max-w-xl text-ink-2">{description}</p>}
      </div>
      {actions}
    </header>
  );
}
