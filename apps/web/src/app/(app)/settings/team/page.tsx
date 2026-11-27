import { can } from '@niansmail/shared';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { TeamManager, type Member, type PendingInvite } from '@/features/settings/team-manager';
import { getMe, serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Team' };

export default async function TeamPage() {
  const me = await getMe();
  if (!me) redirect('/login');
  const ws = me.workspaces.find((w) => w.id === me.activeWorkspaceId) ?? me.workspaces[0];
  if (!ws) redirect('/onboarding');
  const [members, invitations] = await Promise.all([
    serverApi<Member[]>(`/workspaces/${ws.id}/members`),
    can(ws.role, 'members:manage') ? serverApi<PendingInvite[]>(`/workspaces/${ws.id}/invitations`) : Promise.resolve(null),
  ]);
  return <TeamManager key={ws.id} workspaceId={ws.id} me={me.user.id} role={ws.role} members={members ?? []} invitations={invitations} />;
}
