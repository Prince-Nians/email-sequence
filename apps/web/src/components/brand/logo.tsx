import { cn } from '@/lib/cn';

/** NiansMail mark: an envelope whose flap forms a forward arrow. Own artwork, no third-party assets. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn('size-7 shrink-0', className)}>
      <defs>
        <linearGradient id="nm-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8b6bff" />
          <stop offset="1" stopColor="#4a2fc4" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#nm-g)" />
      <rect width="32" height="32" rx="9" fill="none" stroke="rgb(255 255 255 / .22)" />
      <path d="M8.5 11.5h15a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 7 21v-8a1.5 1.5 0 0 1 1.5-1.5Z" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="m8 13 8 5.5 8-5.5" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
