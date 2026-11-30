'use client';

import { can, type EmailTemplateDto } from '@niansmail/shared';
import { useCallback } from 'react';
import { useActiveWorkspace } from '@/components/session/me-provider';
import { useRemote } from '@/features/leads/hooks';
import { api } from '@/lib/api';

/** The workspace's saved templates, a path builder for the endpoints, and what the current role may do. */
export function useTemplates() {
  const ws = useActiveWorkspace();
  const path = useCallback((p = '') => `/workspaces/${ws.id}/templates${p}`, [ws.id]);
  const { data, error, loading, reload } = useRemote<EmailTemplateDto[]>(`templates:${ws.id}`, () => api<EmailTemplateDto[]>(path()));
  return { ws, path, templates: data, error, loading: loading && !data, reload, canWrite: can(ws.role, 'campaign:write') };
}
