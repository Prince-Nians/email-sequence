'use client';

import { can, type LeadDto } from '@niansmail/shared';
import { useCallback, useEffect, useState } from 'react';
import { useActiveWorkspace } from '@/components/session/me-provider';
import { api, ApiError } from '@/lib/api';
import type { CustomFieldDef } from './filter-model';

/** Fetches once per key and keeps the previous data on screen while the next request is in flight. */
export function useRemote<T>(key: string, load: () => Promise<T>) {
  const [state, setState] = useState<{ key: string; data?: T; error?: string }>({ key: '' });
  const [nonce, setNonce] = useState(0);
  const fullKey = `${key}#${nonce}`;
  useEffect(() => {
    let cancelled = false;
    load()
      .then((data) => { if (!cancelled) setState({ key: fullKey, data }); })
      .catch((e) => { if (!cancelled) setState((s) => ({ key: fullKey, data: s.data, error: e instanceof ApiError ? e.message : 'Something went wrong. Try again.' })); });
    return () => { cancelled = true; };
  // `load` is intentionally not a dependency: callers pass a fresh closure every render; the key decides when to refetch.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullKey]);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { data: state.data, error: state.key === fullKey ? state.error : undefined, loading: state.key !== fullKey, reload };
}

export interface Meta {
  lists: { id: string; name: string; count: number }[];
  segments: { id: string; name: string; filter: unknown; count: number }[];
  tags: { id: string; name: string; count: number }[];
  customFields: (CustomFieldDef & { id: string })[];
  members: { userId: string; name: string; email: string }[];
}

/** Workspace-scoped paths, permissions, and the supporting lists the leads screens need. */
export function useLeadsWorkspace() {
  const ws = useActiveWorkspace();
  const path = useCallback((p: string) => `/workspaces/${ws.id}${p}`, [ws.id]);
  const { data, reload, loading } = useRemote<Meta>(`meta:${ws.id}`, async () => {
    const [lists, segments, tags, customFields, members] = await Promise.all([
      api<Meta['lists']>(path('/lists')), api<Meta['segments']>(path('/segments')), api<Meta['tags']>(path('/tags')),
      api<Meta['customFields']>(path('/custom-fields')), api<Meta['members']>(path('/members')),
    ]);
    return { lists, segments, tags, customFields, members };
  });
  return {
    ws, path, meta: data ?? { lists: [], segments: [], tags: [], customFields: [], members: [] }, metaLoading: loading, reloadMeta: reload,
    canWrite: can(ws.role, 'lead:write'), canExport: can(ws.role, 'lead:export'), canManage: can(ws.role, 'workspace:manage'),
  };
}

export type { LeadDto };
