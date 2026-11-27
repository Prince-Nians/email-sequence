import { PageHeader } from '@/components/shell/page-header';
import { SettingsTabs } from '@/features/settings/settings-tabs';

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PageHeader title="Settings" description="Your profile, this workspace and the people in it." />
      <SettingsTabs />
      {children}
    </>
  );
}
