/** Circular progress. The arc draws in on mount; label sits in the middle. */
export function ProgressRing({ value, max, size = 52, label }: { value: number; max: number; size?: number; label: string }) {
  const r = (size - 8) / 2;
  const c = 2 * Math.PI * r;
  const frac = max === 0 ? 0 : value / max;
  return (
    <div role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-label={label} className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth="4" className="stroke-sunken" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth="4" strokeLinecap="round" className="stroke-brand-600"
          strokeDasharray={c} strokeDashoffset={c * (1 - frac)} style={{ ['--len' as string]: c, animation: 'draw 0.9s 0.3s cubic-bezier(0.2,0.7,0.2,1) both' }} />
      </svg>
      <span className="absolute text-xs font-semibold tabular-nums tracking-normal">{value}/{max}</span>
    </div>
  );
}
