'use client';

import { can, type MailboxDto } from '@niansmail/shared';
import { useCallback } from 'react';
import { useActiveWorkspace } from '@/components/session/me-provider';
import { api } from '@/lib/api';
import { useRemote } from '@/features/leads/hooks';

/** The workspace's mailboxes, plus a path builder for the mailbox endpoints and what the current role may do. */
export function useMailboxes() {
  const ws = useActiveWorkspace();
  const path = useCallback((p = '') => `/workspaces/${ws.id}/mailboxes${p}`, [ws.id]);
  const { data, error, loading, reload } = useRemote<MailboxDto[]>(`mailboxes:${ws.id}`, () => api<MailboxDto[]>(path()));
  return { ws, path, mailboxes: data, error, loading: loading && !data, reload, canManage: can(ws.role, 'mailbox:manage') };
}
