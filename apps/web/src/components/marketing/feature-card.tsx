import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/**
 * A grainy gradient stage with a product panel on it, and a title and text underneath.
 * `clip` lets the panel run off the bottom edge (first row); otherwise the panel is fully shown.
 */
export function FeatureCard({ vis, clip = false, title, text, children }: { vis: string; clip?: boolean; title: string; text: string; children: ReactNode }) {
  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-[28px] border border-line bg-surface shadow-card transition-[transform,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-lift">
      <div aria-hidden className={cn('grain relative overflow-hidden px-6 pt-6 sm:px-7 sm:pt-7', vis, clip ? 'h-[333px]' : 'flex h-[450px] items-center pb-6 sm:pb-7 sm:pt-7')}>
        <div className={cn('relative rounded-[20px] bg-surface p-5 text-ink shadow-[0_24px_50px_-20px_rgb(20_10_70/0.55)] ring-1 ring-black/5 transition-transform duration-500 group-hover:-translate-y-1', clip ? 'h-full' : 'w-full')}>{children}</div>
      </div>
      <div className="p-6 sm:p-7">
        <h3 className="font-display t-h5">{title}</h3>
        <p className="mt-2 text-[15.5px] leading-[1.5] text-ink-2">{text}</p>
      </div>
    </article>
  );
}

/** Heading on the left, supporting text and a button on the right: the rhythm every section opens with. */
export function SectionIntro({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="grid items-end gap-8 lg:grid-cols-[minmax(0,747fr)_minmax(0,533fr)] lg:gap-16">
      <h2 className="max-w-[640px] font-display t-h2">{title}</h2>
      {(text || action) && (
        <div className="pb-1">
          {text && <p className="max-w-[500px] text-lg leading-[1.55] text-ink-2">{text}</p>}
          {action && <div className="mt-6">{action}</div>}
        </div>
      )}
    </div>
  );
}
