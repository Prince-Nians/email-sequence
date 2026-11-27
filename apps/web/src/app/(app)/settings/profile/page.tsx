import type { Metadata } from 'next';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader, CardTitle } from '@/components/ui/card';
import { ProfileForm } from '@/features/settings/forms';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Profile' };

export default async function ProfilePage() {
  const me = await getMe();
  if (!me) redirect('/login');
  return (
    <Card className="max-w-2xl">
      <CardHeader><CardTitle>Your profile</CardTitle></CardHeader>
      <CardBody className="grid gap-6">
        <div>
          <p className="text-sm font-medium">Email</p>
          <p className="mt-1 flex items-center gap-2 text-ink-2">{me.user.email}{me.user.emailVerified ? <Badge tone="ok">Verified</Badge> : <Badge tone="warn">Not verified</Badge>}</p>
        </div>
        <ProfileForm name={me.user.name} />
      </CardBody>
    </Card>
  );
}
