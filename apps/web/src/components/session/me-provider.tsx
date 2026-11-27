'use client';

import type { MeResponse } from '@niansmail/shared';
import { createContext, useContext, type ReactNode } from 'react';

const Ctx = createContext<MeResponse | null>(null);

/** The logged-in user and workspaces, resolved on the server per request and shared with client components. */
export function MeProvider({ me, children }: { me: MeResponse; children: ReactNode }) {
  return <Ctx.Provider value={me}>{children}</Ctx.Provider>;
}

export function useMe(): MeResponse {
  const me = useContext(Ctx);
  if (!me) throw new Error('useMe must be used inside the signed-in app shell');
  return me;
}

export function useActiveWorkspace() {
  const me = useMe();
  return me.workspaces.find((w) => w.id === me.activeWorkspaceId) ?? me.workspaces[0]!;
}
