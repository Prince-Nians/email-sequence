'use client';

import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { HIDDEN_KEY, readHidden } from './columns';

// The choice lives in this browser's storage. If storage is blocked, it is kept in memory for this visit instead.
let memory: string | null = null;
const listeners = new Set<() => void>();
const read = (): string | null => { try { return window.localStorage.getItem(HIDDEN_KEY) ?? memory; } catch { return memory; } };
const write = (value: string) => {
  memory = value;
  try { window.localStorage.setItem(HIDDEN_KEY, value); } catch { /* kept in memory */ }
  listeners.forEach((l) => l());
};
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  window.addEventListener('storage', cb);
  return () => { listeners.delete(cb); window.removeEventListener('storage', cb); };
};

/** The columns the person has hidden, and a way to change them. The server and the first browser render show everything. */
export function useHiddenColumns() {
  const raw = useSyncExternalStore(subscribe, read, () => null);
  const hidden = useMemo(() => readHidden(raw), [raw]);
  const setHidden = useCallback((next: Set<string>) => write(JSON.stringify([...next])), []);
  return [hidden, setHidden] as const;
}
