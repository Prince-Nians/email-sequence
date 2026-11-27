'use client';

import { LogOut } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';

export function LogoutButton({ variant = 'secondary', icon = false, className }: { variant?: 'secondary' | 'ghost'; icon?: boolean; className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button variant={variant} size="sm" disabled={busy} className={cn(className)} onClick={async () => {
      setBusy(true);
      try { await api('/auth/logout', { body: {} }); } finally { router.replace('/login'); router.refresh(); }
    }}>{icon && <LogOut className="size-4" aria-hidden />}{busy ? 'Logging out…' : 'Log out'}</Button>
  );
}
