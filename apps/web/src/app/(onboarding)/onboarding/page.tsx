import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { OnboardingWizard } from '@/features/onboarding/wizard';
import { getMe } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Set up your workspace' };

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const me = await getMe();
  if (!me) redirect('/login');
  const creatingAnother = (await searchParams).new === '1';
  if (me.workspaces.length > 0 && !creatingAnother) redirect('/dashboard');
  return <OnboardingWizard first={me.workspaces.length === 0} />;
}
