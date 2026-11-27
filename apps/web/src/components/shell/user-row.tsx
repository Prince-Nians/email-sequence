'use client';

import { useMe } from '@/components/session/me-provider';
import { LogoutButton } from '@/features/auth/logout-button';

/** Who you are, and a clearly visible way out. Log out gets its own full-width row so it can never be squeezed off screen. */
export function UserRow() {
  const { user } = useMe();
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center gap-2.5 px-1 pt-1">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-50 text-xs font-semibold text-brand-700">{user.name.charAt(0).toUpperCase()}</span>
        <span className="min-w-0 flex-1 text-sm">
          <span className="block truncate font-medium leading-tight">{user.name}</span>
          <span className="block truncate text-xs leading-tight text-ink-3">{user.email}</span>
        </span>
      </div>
      <LogoutButton variant="secondary" icon className="w-full justify-center" />
    </div>
  );
}
