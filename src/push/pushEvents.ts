import { useEffect, useRef } from 'react';
import { listInbox, parseInbox } from '../api';

export type PushEventKind = 'call' | 'broker' | 'driver_chat' | 'tracking';
type Listener = (kind: PushEventKind, data: Record<string, string | undefined>) => void;

const listeners = new Set<Listener>();

/** Tells open screens that a push arrived, so they can refresh their data. */
export function emitPush(kind: PushEventKind, data: Record<string, string | undefined>) {
  listeners.forEach((l) => l(kind, data));
}

/** Runs `refresh` whenever a push of one of these kinds arrives while the app is open. */
export function usePushRefresh(kinds: PushEventKind[], refresh: () => void) {
  const cb = useRef(refresh);
  cb.current = refresh;
  const key = kinds.join(',');
  useEffect(() => {
    const l: Listener = (k) => { if (key.split(',').includes(k)) cb.current(); };
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, [key]);
}

/** Number of unread inbox items (GET /api/inbox). Returns 0 if the inbox cannot be read. */
export async function fetchUnreadCount(): Promise<number> {
  try {
    return parseInbox(await listInbox()).filter((m) => !m.read).length;
  } catch {
    return 0;
  }
}
