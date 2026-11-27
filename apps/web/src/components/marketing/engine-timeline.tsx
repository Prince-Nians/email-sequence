import { Ban, Check, Mail, MessageSquareReply } from 'lucide-react';
import { cn } from '@/lib/cn';

const ROWS = [
  { day: 'Day 1', icon: Mail, title: 'Email sent', note: 'Step 1 goes out inside the sending window.', tone: 'bg-brand-50 text-brand-700', done: true },
  { day: 'Day 3', icon: MessageSquareReply, title: 'Reply received', note: 'The lead answers. Their sequence stops here.', tone: 'bg-ok-bg text-ok', done: true },
  { day: 'Day 5', icon: Ban, title: 'Follow-up cancelled', note: 'It was already scheduled. It never sends.', tone: 'bg-danger-bg text-danger', done: false },
  { day: 'Day 8', icon: Ban, title: 'Last email cancelled', note: 'Nothing else is sent to this lead.', tone: 'bg-danger-bg text-danger', done: false },
];

export function EngineTimeline() {
  return (
    <figure className="rounded-xl border border-line bg-surface p-5 shadow-card sm:p-6">
      <ol className="relative grid gap-5">
        <span aria-hidden className="absolute bottom-3 left-[19px] top-3 w-px bg-line-strong" />
        {ROWS.map(({ day, icon: Icon, title, note, tone, done }) => (
          <li key={day} className="relative flex items-start gap-4">
            <span className={cn('relative z-10 grid size-10 shrink-0 place-items-center rounded-full ring-4 ring-surface', tone)}><Icon className="size-4" aria-hidden /></span>
            <div className="pt-0.5">
              <p className="text-xs font-medium text-ink-3">{day}</p>
              <p className={cn('font-medium', !done && 'line-through decoration-danger/50')}>{title}</p>
              <p className="text-sm text-ink-2">{note}</p>
            </div>
            {done && <Check className="ml-auto mt-2 size-4 text-ok" aria-hidden />}
          </li>
        ))}
      </ol>
      <figcaption className="mt-5 border-t border-line pt-3 text-xs text-ink-3">Example sequence. A reply, bounce or unsubscribe cancels everything still queued for that lead.</figcaption>
    </figure>
  );
}
