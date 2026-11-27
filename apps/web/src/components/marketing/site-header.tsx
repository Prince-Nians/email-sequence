'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { ArrowRight } from 'lucide-react';
import { LogoMark } from '@/components/brand/logo';
import { ThemeIconButton } from '@/components/shell/theme-toggle';

const LINKS = [
  { href: '#how-it-works', label: 'How it works' },
  { href: '#features', label: 'Features' },
  { href: '#faq', label: 'FAQ' },
];

/**
 * Fixed over the hero (like zapmail.ai): sits 40px down under the announcement bar, rides up as you
 * scroll, then condenses into a blurred pill. One rAF-throttled passive scroll listener writes a CSS
 * variable; all visual change is CSS transitions.
 */
export function SiteHeader() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const el = ref.current;
      if (!el) return;
      const y = window.scrollY;
      el.style.setProperty('--top', `${Math.max(12, 40 - y)}px`);
      el.dataset.scrolled = y > 56 ? 'true' : 'false';
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); if (raf) cancelAnimationFrame(raf); };
  }, []);

  return (
    <header ref={ref} data-scrolled="false" className="group pointer-events-none fixed inset-x-0 z-40 top-[var(--top,40px)]">
      <div className="pointer-events-auto mx-auto flex h-[68px] max-w-[1456px] items-center justify-between px-4 text-white transition-[max-width,background-color,border-radius,padding,box-shadow,color] duration-500 ease-out sm:px-12 group-data-[scrolled=true]:mx-3 group-data-[scrolled=true]:h-14 group-data-[scrolled=true]:max-w-[1100px] sm:group-data-[scrolled=true]:mx-auto group-data-[scrolled=true]:rounded-full group-data-[scrolled=true]:border group-data-[scrolled=true]:border-line group-data-[scrolled=true]:bg-surface/80 group-data-[scrolled=true]:px-4 group-data-[scrolled=true]:text-ink group-data-[scrolled=true]:shadow-pop group-data-[scrolled=true]:backdrop-blur-xl group-data-[scrolled=true]:sm:px-5">
        <Link href="/" className="flex items-center gap-2.5" aria-label="NiansMail home">
          <LogoMark className="size-8" />
          <span className="hidden text-base font-semibold tracking-[-0.01em] min-[360px]:inline sm:text-lg">NiansMail</span>
        </Link>
        <nav aria-label="Primary" className="hidden items-center md:flex">
          {LINKS.map((l) => (
            <a key={l.href} href={l.href} className="rounded-full px-3.5 py-2 text-[15px] font-medium opacity-80 transition-[opacity,background-color] hover:bg-white/10 hover:opacity-100 group-data-[scrolled=true]:hover:bg-sunken">{l.label}</a>
          ))}
        </nav>
        <div className="flex items-center gap-1.5">
          <ThemeIconButton className="size-8 opacity-80 hover:bg-white/10 hover:opacity-100 group-data-[scrolled=true]:hover:bg-sunken sm:size-9" />
          <Link href="/login" className="whitespace-nowrap rounded-full px-2.5 py-2 text-[15px] font-medium opacity-90 transition-[opacity,background-color] hover:bg-white/10 hover:opacity-100 group-data-[scrolled=true]:hover:bg-sunken sm:px-3.5">Log in</Link>
          <Link href="/signup" className="inline-flex h-[38px] items-center whitespace-nowrap rounded-full bg-white px-3.5 text-sm sm:px-4 font-semibold tracking-[-0.005em] text-[#0d0d0e] transition-[transform,background-color,color] duration-200 hover:scale-[1.03] active:scale-95 group-data-[scrolled=true]:bg-brand-600 group-data-[scrolled=true]:text-white group-data-[scrolled=true]:hover:bg-brand-700">Get started<ArrowRight className="ml-1.5 hidden size-4 sm:group-data-[scrolled=true]:block" aria-hidden /></Link>
        </div>
      </div>
    </header>
  );
}
