import Link from 'next/link';
import { LogoMark } from '@/components/brand/logo';

const COLS = [
  { title: 'Product', links: [{ href: '#how-it-works', label: 'How it works' }, { href: '#features', label: 'Features' }, { href: '#limits', label: 'Safety and limits' }, { href: '#compare', label: 'Compare' }, { href: '#faq', label: 'FAQ' }] },
  { title: 'Account', links: [{ href: '/login', label: 'Log in' }, { href: '/signup', label: 'Sign up' }] },
];

/** Link columns, then a giant gradient wordmark that fills the width. */
export function SiteFooter() {
  return (
    <footer className="overflow-hidden border-t border-line bg-surface">
      <div className="mx-auto max-w-[1456px] px-5 pt-14 sm:px-12">
        <div className="flex flex-wrap justify-between gap-10">
          <div className="max-w-xs">
            <div className="flex items-center gap-2.5"><LogoMark className="size-7" /><span className="text-lg font-semibold tracking-[-0.01em]">NiansMail</span></div>
            <p className="mt-3 text-sm text-ink-2">Outreach where every lead gets their own path. In early development.</p>
          </div>
          <nav aria-label="Footer" className="flex gap-16">
            {COLS.map((c) => (
              <div key={c.title}>
                <p className="mb-3 text-sm font-semibold">{c.title}</p>
                <ul className="grid gap-2 text-sm text-ink-2">
                  {c.links.map((l) => (
                    <li key={l.label}>{l.href.startsWith('/') ? <Link href={l.href} className="transition-colors hover:text-ink">{l.label}</Link> : <a href={l.href} className="transition-colors hover:text-ink">{l.label}</a>}</li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <p aria-hidden className="wordmark mx-auto mb-2 mt-12 select-none whitespace-nowrap text-center font-display text-[clamp(56px,20.3vw,300px)] leading-[1.12] tracking-[-0.01em]">NiansMail</p>
      </div>
      <div className="border-t border-line">
        <div className="mx-auto flex max-w-[1456px] flex-wrap items-center justify-between gap-3 px-5 py-5 text-sm text-ink-3 sm:px-12">
          <span>© 2026 NiansMail</span><span>Sign-up is not open yet.</span>
        </div>
      </div>
    </footer>
  );
}
