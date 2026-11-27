import { GitBranch, Mail, Timer } from 'lucide-react';

/** Decorative mini-sequence: the product's core idea at a glance. Purely illustrative, hidden from assistive tech. */
export function HeroArt() {
  const chip = 'flex items-center gap-2.5 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm font-medium text-white shadow-[0_8px_24px_-12px_rgb(0_0_0/0.5)] backdrop-blur-md';
  const line = <span className="flow-line mx-auto block h-5 opacity-70" style={{ backgroundImage: 'repeating-linear-gradient(to bottom, rgb(255 255 255 / .55) 0 4px, transparent 4px 8px)' }} />;
  return (
    <div aria-hidden className="float relative hidden w-56 flex-col items-stretch md:flex">
      <div className={`${chip} rise`} style={{ ['--i' as string]: 3 }}><span className="grid size-6 place-items-center rounded-md bg-white/20"><Mail className="size-3.5" /></span>Send email</div>
      <div className="rise" style={{ ['--i' as string]: 4 }}>{line}</div>
      <div className={`${chip} rise w-36 self-center`} style={{ ['--i' as string]: 5 }}><Timer className="size-3.5" />Wait 2 days</div>
      <div className="rise" style={{ ['--i' as string]: 6 }}>{line}</div>
      <div className={`${chip} rise`} style={{ ['--i' as string]: 7 }}><span className="grid size-6 place-items-center rounded-md bg-white/20"><GitBranch className="size-3.5" /></span>Replied?</div>
      <div className="rise mt-2 grid grid-cols-2 gap-2 text-xs font-medium text-white/90" style={{ ['--i' as string]: 8 }}>
        <span className="rounded-md bg-emerald-400/25 px-2 py-1 text-center ring-1 ring-emerald-300/30">Stop</span>
        <span className="rounded-md bg-white/15 px-2 py-1 text-center ring-1 ring-white/20">Follow up</span>
      </div>
    </div>
  );
}
