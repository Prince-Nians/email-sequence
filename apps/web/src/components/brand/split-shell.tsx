import { Check } from 'lucide-react';
import Link from 'next/link';
import { AuthShowcase } from '@/components/brand/auth-showcase';
import { LogoMark } from '@/components/brand/logo';
import { ThemeIconButton } from '@/components/shell/theme-toggle';
import { cn } from '@/lib/cn';

const PROMISES = [
  'Every lead moves through your sequence on their own schedule.',
  'A reply, bounce or unsubscribe stops everything still queued.',
  'Every number says how it is known: confirmed, tracked or estimated.',
];

/** Form on the left, animated product story on the right. Used by auth pages and onboarding. */
export function SplitShell({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="flex flex-col px-6 py-6 sm:px-12">
        <div className="flex items-center justify-between">
          <Link href="/" className="flex w-fit items-center gap-2.5" aria-label="NiansMail home">
            <LogoMark className="size-8" /><span className="text-lg font-semibold tracking-[-0.01em]">NiansMail</span>
          </Link>
          <ThemeIconButton className="text-ink-2 hover:bg-sunken hover:text-ink" />
        </div>
        <div className={cn('mx-auto flex w-full flex-1 flex-col justify-center py-10', wide ? 'max-w-xl' : 'max-w-sm')}>{children}</div>
      </div>
      <aside aria-label="About NiansMail" className="hero-glow grain relative hidden overflow-hidden p-10 text-white lg:flex lg:flex-col lg:justify-center">
        <div aria-hidden className="hero-grid absolute inset-0" />
        <div className="relative mx-auto flex w-full max-w-md flex-col items-center">
          <h2 className="rise font-display t-h3 w-full">Every lead on their own path</h2>
          <ul className="mt-6 grid w-full gap-3">
            {PROMISES.map((p, i) => (
              <li key={p} className="rise flex gap-3 text-[15px] text-white/90" style={{ ['--i' as string]: i + 2 }}>
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-white/20"><Check className="size-3" aria-hidden /></span>{p}
              </li>
            ))}
          </ul>
          <div className="rise mt-10" style={{ ['--i' as string]: 5 }}><AuthShowcase /></div>
        </div>
      </aside>
    </div>
  );
}
