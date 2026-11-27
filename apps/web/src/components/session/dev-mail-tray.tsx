'use client';

import { Mail } from 'lucide-react';
import { useEffect, useState } from 'react';

interface Msg { to: string; subject: string; text: string; at: string }

const URL_RE = /(https?:\/\/[^\s]+)/g;
function linkify(text: string) {
  return text.split(URL_RE).map((part, i) => (URL_RE.test(part) ? <a key={i} href={part} className="break-all font-medium text-brand-700 underline">{part}</a> : part));
}

/**
 * Development only. The API has no real mail transport yet, so emails it would send (verification, password
 * reset, invitations) are readable here. The endpoint does not exist in production, so this renders nothing there.
 */
export function DevMailTray() {
  const [available, setAvailable] = useState(false);
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);

  useEffect(() => {
    let cancelled = false;
    const run = () => {
      fetch('/api/v1/dev/outbox', { credentials: 'same-origin' })
        .then(async (res) => {
          if (cancelled) return;
          if (!res.ok) { setAvailable(false); return; }
          const body = (await res.json()) as { data: Msg[] };
          if (!cancelled) { setAvailable(true); setMsgs(body.data); }
        })
        .catch(() => { if (!cancelled) setAvailable(false); });
    };
    run();
    const timer = open ? setInterval(run, 3000) : undefined;
    return () => { cancelled = true; if (timer) clearInterval(timer); };
  }, [open]);

  if (!available) return null;
  return (
    <div className="fixed bottom-4 right-4 z-50 max-w-[calc(100vw-2rem)] print:hidden">
      {open && (
        <div className="pop-in mb-2 w-[420px] max-w-full overflow-hidden rounded-xl border border-line bg-surface shadow-pop">
          <div className="border-b border-line px-4 py-3"><p className="font-semibold">Dev mail</p><p className="text-xs text-ink-2">Development only. Nothing is actually sent.</p></div>
          <ul className="max-h-80 divide-y divide-line overflow-y-auto">
            {msgs.length === 0 && <li className="px-4 py-6 text-center text-sm text-ink-2">No emails yet.</li>}
            {msgs.map((m) => (
              <li key={m.at + m.subject} className="px-4 py-3 text-sm">
                <p className="font-medium">{m.subject}</p>
                <p className="text-xs text-ink-3">To {m.to}</p>
                <p className="mt-1.5 whitespace-pre-wrap text-ink-2">{linkify(m.text)}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="ml-auto flex items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-2 text-sm font-medium shadow-pop transition-transform hover:scale-[1.03] active:scale-95">
        <Mail className="size-4 text-brand-700" aria-hidden />Dev mail{msgs.length > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-xs text-white">{msgs.length}</span>}
      </button>
    </div>
  );
}
