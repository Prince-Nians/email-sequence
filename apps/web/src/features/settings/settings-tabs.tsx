'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/cn';

const TABS = [{ href: '/settings/profile', label: 'Profile' }, { href: '/settings/workspace', label: 'Workspace' }, { href: '/settings/team', label: 'Team' }, { href: '/settings/custom-fields', label: 'Custom fields' }];

export function SettingsTabs() {
  const path = usePathname();
  return (
    <nav aria-label="Settings sections" className="mb-8 flex gap-1 overflow-x-auto border-b border-line">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} aria-current={path.startsWith(t.href) ? 'page' : undefined}
          className={cn('-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors', path.startsWith(t.href) ? 'border-ink text-ink' : 'border-transparent text-ink-2 hover:text-ink')}>{t.label}</Link>
      ))}
    </nav>
  );
}
