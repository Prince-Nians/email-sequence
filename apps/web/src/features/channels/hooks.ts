'use client';

import { can, type ChannelConnectionDto, type ConnectionChannel } from '@niansmail/shared';
import { useCallback } from 'react';
import { useActiveWorkspace } from '@/components/session/me-provider';
import { useRemote } from '@/features/leads/hooks';
import { api } from '@/lib/api';

/** The workspace's WhatsApp and SMS connections, a path builder for their endpoints, and what the current role may do. */
export function useChannelConnections() {
  const ws = useActiveWorkspace();
  const path = useCallback((p = '') => `/workspaces/${ws.id}/channels${p}`, [ws.id]);
  const { data, error, loading, reload } = useRemote<ChannelConnectionDto[]>(`channels:${ws.id}`, () => api<ChannelConnectionDto[]>(path()));
  return { ws, path, connections: data, error, loading: loading && !data, reload, canManage: can(ws.role, 'integrations:manage') };
}

export const connectionFor = (list: ChannelConnectionDto[] | undefined, channel: ConnectionChannel) => list?.find((c) => c.channel === channel);
