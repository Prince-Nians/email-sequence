'use client';

import { Ban, Check, GitBranch, Mail, MessageSquareReply, Timer } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { cn } from '@/lib/cn';

/**
 * Looping story: a lead enters, gets an email, waits, replies, and the queued follow-up is cancelled.
 * State-driven so every move is a CSS transition (transform/opacity only). Decorative: the real
 * guarantees are described in text beside it. Freezes on the final frame for reduced motion.
 */
const STATES = 7; // 0 idle, 1 sent, 2 waiting, 3 reply, 4 branch, 5 hold, 6 fade
const HOLD = [700, 1500, 2100, 1700, 2600, 1400, 700];

const NODE_H = 60;
const GAP = 44;
const Y = { a: 0, b: NODE_H + GAP, c: (NODE_H + GAP) * 2, d: (NODE_H + GAP) * 3 };

const MQ = '(prefers-reduced-motion: reduce)';
const subscribeMotion = (cb: () => void) => { const m = window.matchMedia(MQ); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); };

export function AuthShowcase() {
  const [loopState, setState] = useState(0);
  const reduced = useSyncExternalStore(subscribeMotion, () => window.matchMedia(MQ).matches, () => false);
  const state = reduced ? 4 : loopState;
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (reduced) return;
    let t: ReturnType<typeof setTimeout>;
    let s = 0;
    const tick = () => { t = setTimeout(() => { s = (s + 1) % STATES; setState(s); tick(); }, HOLD[s]); };
    tick();
    return () => clearTimeout(t);
  }, [reduced]);

  // Gentle pointer parallax on the whole stage.
  useEffect(() => {
    const el = stage.current?.parentElement?.parentElement;
    if (!el || reduced) return;
    let raf = 0;
    const move = (e: PointerEvent) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        stage.current?.style.setProperty('--rx', `${(-y * 6).toFixed(2)}deg`);
        stage.current?.style.setProperty('--ry', `${(x * 8).toFixed(2)}deg`);
      });
    };
    el.addEventListener('pointermove', move, { passive: true });
    return () => { el.removeEventListener('pointermove', move); if (raf) cancelAnimationFrame(raf); };
  }, [reduced]);

  const tokenY = state <= 1 ? Y.a : state === 2 ? Y.b : state === 3 ? Y.c : Y.d;
  const tokenX = state >= 4 ? '27%' : '50%';
  const show = state >= 1 && state <= 5;
  const done = state >= 4;

  const card = (active: boolean) =>
    cn('absolute inset-x-0 flex items-center gap-3 rounded-xl border px-4 backdrop-blur-md transition-[background-color,border-color,box-shadow,transform] duration-500',
      active ? 'border-white/50 bg-white/20 shadow-[0_0_0_4px_rgb(255_255_255/0.08),0_18px_40px_-16px_rgb(10_0_60/0.7)]' : 'border-white/15 bg-white/[0.07]');
  const chip = 'grid size-8 shrink-0 place-items-center rounded-lg bg-white/20';

  return (
    <div aria-hidden className="relative mx-auto w-[340px] select-none">
      {/* Drifting light, behind the stage */}
      <span className="pointer-events-none absolute -left-24 -top-16 size-72 rounded-full bg-[#8b6bff]/40 blur-3xl" style={{ animation: 'drift-a 16s ease-in-out infinite alternate' }} />
      <span className="pointer-events-none absolute -bottom-20 -right-20 size-72 rounded-full bg-[#5ad1ff]/20 blur-3xl" style={{ animation: 'drift-b 19s ease-in-out infinite alternate' }} />

      <div ref={stage} className="relative transition-transform duration-300 ease-out" style={{ transform: 'perspective(1000px) rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg))', height: Y.d + NODE_H + 4 }}>
        {/* Connectors */}
        {[Y.a, Y.b, Y.c].map((y) => (
          <span key={y} className="flow-line absolute left-1/2 -translate-x-1/2 opacity-60" style={{ position: 'absolute', top: y + NODE_H, height: GAP, backgroundImage: 'repeating-linear-gradient(to bottom, rgb(255 255 255 / .5) 0 4px, transparent 4px 8px)' }} />
        ))}

        {/* Step cards */}
        <div className={card(state === 1)} style={{ top: Y.a, height: NODE_H }}>
          <span className={chip}><Mail className="size-4 text-white" /></span>
          <span className="flex-1 text-sm font-semibold text-white">Send email</span>
          <span className={cn('grid size-5 place-items-center rounded-full bg-emerald-400 text-emerald-950 transition-[transform,opacity] duration-300', state >= 1 && state <= 5 ? 'scale-100 opacity-100' : 'scale-50 opacity-0')}><Check className="size-3" /></span>
        </div>

        <div className={card(state === 2)} style={{ top: Y.b, height: NODE_H }}>
          <span className={chip}><Timer className="size-4 text-white" /></span>
          <span className="flex-1">
            <span className="block text-sm font-semibold text-white">Wait 2 days</span>
            <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-white/15">
              <span className="block h-full origin-left rounded-full bg-white/80 transition-transform ease-linear" style={{ transform: `scaleX(${state === 2 ? 1 : state > 2 && state <= 5 ? 1 : 0})`, transitionDuration: state === 2 ? '1.9s' : '0.3s' }} />
            </span>
          </span>
        </div>

        <div className={card(state === 3)} style={{ top: Y.c, height: NODE_H }}>
          <span className={chip}><GitBranch className="size-4 text-white" /></span>
          <span className="flex-1 text-sm font-semibold text-white">Replied?</span>
          <span className={cn('rounded-full bg-emerald-400 px-2 py-0.5 text-[11px] font-semibold text-emerald-950 transition-[transform,opacity] duration-300', state >= 3 && state <= 5 ? 'scale-100 opacity-100' : 'scale-75 opacity-0')}>Yes</span>
        </div>

        {/* Branch outcomes */}
        <div className="absolute inset-x-0 grid grid-cols-2 gap-3" style={{ top: Y.d, height: NODE_H }}>
          <div className={cn('flex items-center justify-center gap-2 rounded-xl border text-sm font-semibold text-white backdrop-blur-md transition-[background-color,border-color,box-shadow] duration-500', done && state <= 5 ? 'border-emerald-300/60 bg-emerald-400/25 shadow-[0_0_30px_-6px_rgb(52_211_153/0.7)]' : 'border-white/15 bg-white/[0.07]')}>
            <Check className="size-4" />Stop
          </div>
          <div className={cn('flex flex-col items-center justify-center rounded-xl border border-white/15 bg-white/[0.07] text-sm font-semibold text-white backdrop-blur-md transition-opacity duration-500', done && state <= 5 ? 'opacity-60' : 'opacity-100')}>
            <span className={cn('transition-[text-decoration-color] duration-300', done && state <= 5 && 'line-through decoration-white/70')}>Follow up</span>
            <span className={cn('flex items-center gap-1 text-[11px] font-medium text-white/80 transition-[opacity,height] duration-300', done && state <= 5 ? 'h-4 opacity-100' : 'h-0 opacity-0')}><Ban className="size-3" />Cancelled</span>
          </div>
        </div>

        {/* The lead */}
        <span className="pointer-events-none absolute left-0 top-0 z-10 grid" style={{ transform: `translate3d(calc(${tokenX} * 3.4 - 10px), ${tokenY + NODE_H / 2 - 10}px, 0)`, opacity: show ? 1 : 0, transition: 'transform 0.9s cubic-bezier(0.65,0,0.35,1), opacity 0.4s ease' }}>
          <span className="absolute inset-0 rounded-full bg-white/60" style={{ animation: 'ring-pulse 1.6s ease-out infinite' }} />
          <span className="relative size-5 rounded-full bg-white shadow-[0_0_20px_rgb(255_255_255/0.9)]" />
        </span>

        {/* Reply toast */}
        <div className={cn('absolute right-[-28px] z-20 flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-[#1d1257] shadow-[0_18px_40px_-12px_rgb(10_0_60/0.6)] transition-[transform,opacity] duration-500 ease-out', state >= 3 && state <= 4 ? 'translate-x-0 opacity-100' : 'translate-x-8 opacity-0')} style={{ top: Y.c - 20 }}>
          <MessageSquareReply className="size-4 text-emerald-600" />Reply received
        </div>
      </div>

      {/* Counters */}
      <dl className="relative mt-8 grid grid-cols-3 gap-3 text-center">
        {[['Sent', state >= 1 && state <= 5 ? 1 : 0], ['Replies', state >= 3 && state <= 5 ? 1 : 0], ['Cancelled', state >= 4 && state <= 5 ? 1 : 0]].map(([k, v]) => (
          <div key={k as string} className="rounded-xl border border-white/15 bg-white/[0.07] py-2.5 backdrop-blur-md">
            <dd className="font-display text-3xl leading-none tabular-nums text-white transition-transform duration-300" style={{ transform: v ? 'scale(1.08)' : 'scale(1)' }}>{v as number}</dd>
            <dt className="mt-1 text-xs text-white/70">{k as string}</dt>
          </div>
        ))}
      </dl>
    </div>
  );
}
