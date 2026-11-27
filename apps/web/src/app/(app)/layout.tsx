import { redirect } from 'next/navigation';
import { MeProvider } from '@/components/session/me-provider';
import { Sidebar } from '@/components/shell/sidebar';
import { VerifyBanner } from '@/components/shell/verify-banner';
import { getMe } from '@/lib/server-api';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  if (!me) redirect('/login');
  if (me.workspaces.length === 0) redirect('/onboarding');
  return (
    <MeProvider me={me}>
      <div className="min-h-screen">
        <Sidebar />
        <main className="lg:pl-56">
          <div className="mx-auto max-w-6xl px-4 pb-16 pt-16 sm:px-8 lg:pt-8">
            {!me.user.emailVerified && <VerifyBanner email={me.user.email} />}
            {children}
          </div>
        </main>
      </div>
    </MeProvider>
  );
}
