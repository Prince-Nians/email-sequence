import { Card } from './card';

/** `basis` states how the number is known: provider-confirmed, tracked, or estimated. */
export function Stat({
  label,
  value,
  basis,
}: {
  label: string;
  value: string;
  basis?: 'Provider-confirmed' | 'Tracked' | 'Estimated';
}) {
  return (
    <Card className="p-5">
      <p className="text-sm text-ink-2">{label}</p>
      <p className="mt-2 text-3xl font-semibold tabular-nums">{value}</p>
      {basis && <p className="mt-1 text-xs text-ink-3">{basis}</p>}
    </Card>
  );
}
