import { SplitShell } from '@/components/brand/split-shell';

export default function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return <SplitShell wide>{children}</SplitShell>;
}
