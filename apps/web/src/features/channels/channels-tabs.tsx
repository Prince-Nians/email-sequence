'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/cn';
import { CHANNEL_TABS } from './tabs';

export function ChannelsTabs() {
  const path = usePathname();
  return (
    <nav aria-label="Channels" className="mb-8 flex gap-1 overflow-x-auto border-b border-line">
      {CHANNEL_TABS.map((t) => {
        const active = path.startsWith(t.href);
        return (
          <Link key={t.href} href={t.href} aria-current={active ? 'page' : undefined}
            className={cn('-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors', active ? 'border-ink text-ink' : 'border-transparent text-ink-2 hover:text-ink')}>{t.label}</Link>
        );
      })}
    </nav>
  );
}
