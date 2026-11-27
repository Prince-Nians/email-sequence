import { can } from '@niansmail/shared';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Card, CardBody, CardHeader, CardTitle } from '@/components/ui/card';
import { WorkspaceForm } from '@/features/settings/forms';
import { getMe } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Workspace settings' };

export default async function WorkspaceSettingsPage() {
  const me = await getMe();
  if (!me) redirect('/login');
  const ws = me.workspaces.find((w) => w.id === me.activeWorkspaceId) ?? me.workspaces[0];
  if (!ws) redirect('/onboarding');
  return (
    <Card className="max-w-2xl">
      <CardHeader><CardTitle>Workspace</CardTitle></CardHeader>
      <CardBody><WorkspaceForm key={ws.id} id={ws.id} name={ws.name} timezone={ws.timezone} canEdit={can(ws.role, 'workspace:manage')} /></CardBody>
    </Card>
  );
}
