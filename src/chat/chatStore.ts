import { useMemo, useSyncExternalStore } from 'react';
import { getDriverChat, parseDriverChat, sendDriverChat, type DriverMessage, type Topics } from '../api';

/**
 * Driver chat threads. The server keeps the history (GET /api/driver-chat): this store is a cache of it,
 * plus the message being sent, so the thread shows up at once and survives an app restart.
 */
export type ChatMsg = DriverMessage;

export interface ChatThread {
  key: string;
  loadId: string;
  driverId: string;
  truckId?: string;
  messages: ChatMsg[];
  typing: boolean;
  /** Backend verdict: driver accepted and may be assigned. */
  canAssign: boolean;
  decision: 'accepted' | 'rejected' | null;
  topics: Topics | null;
  updatedAt: number;
}

export const threadKey = (loadId: string, driverId: string, truckId?: string | null) => `${loadId}|${driverId}|${truckId ?? ''}`;

let threads: Record<string, ChatThread> = {};
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => (listeners.add(l), () => { listeners.delete(l); });

const patch = (key: string, fn: (t: ChatThread) => Partial<ChatThread>) => {
  const cur = threads[key];
  if (!cur) return;
  threads = { ...threads, [key]: { ...cur, ...fn(cur) } };
  emit();
};

// Stable snapshot for useSyncExternalStore: the `threads` object only changes on write.
export function useThreadMap(): Record<string, ChatThread> {
  return useSyncExternalStore(subscribe, () => threads, () => threads);
}

export function useChatThreads(): ChatThread[] {
  const map = useThreadMap();
  return useMemo(() => Object.values(map), [map]);
}

export const useChatThread = (key: string): ChatThread | undefined => useThreadMap()[key];

export function ensureThread(loadId: string, driverId: string, truckId?: string | null): ChatThread {
  const key = threadKey(loadId, driverId, truckId);
  if (!threads[key]) {
    threads = {
      ...threads,
      [key]: { key, loadId, driverId, truckId: truckId ?? undefined, messages: [], typing: false, canAssign: false, decision: null, topics: null, updatedAt: Date.now() },
    };
    emit();
  }
  return threads[key];
}

/** Pull the conversation from the server (history, checklist, canAssign). Keeps a message still being sent. */
export async function refreshThread(key: string) {
  const t = threads[key];
  if (!t) return;
  const conv = parseDriverChat(await getDriverChat({ loadId: t.loadId, driverId: t.driverId }), t.driverId);
  patch(key, (c) => {
    const pending = c.messages.filter((m) => m.id.startsWith('local') && !conv.messages.some((x) => x.from === 'me' && x.body === m.body));
    const messages = [...conv.messages, ...pending].sort((a, b) => a.ts - b.ts);
    return {
      messages,
      canAssign: conv.canAssign,
      decision: conv.decision,
      topics: conv.topics.items.length ? conv.topics : c.topics,
      updatedAt: messages.at(-1)?.ts ?? c.updatedAt,
    };
  });
}

let seq = 0;

/** Send a student message, then fetch the server's updated conversation (it holds the driver's reply). */
export async function sendChat(key: string, text: string) {
  const t = threads[key];
  const body = text.trim();
  if (!t || !body) return;
  const mine: ChatMsg = { id: `local${++seq}${Date.now()}`, from: 'me', body, ts: Date.now() };
  patch(key, (c) => ({ messages: [...c.messages, mine], typing: true, updatedAt: mine.ts }));
  try {
    await sendDriverChat({ loadId: t.loadId, driverId: t.driverId, truckId: t.truckId, text: body });
    await refreshThread(key).catch(() => {});
    patch(key, () => ({ typing: false }));
  } catch (e) {
    patch(key, (c) => ({ messages: c.messages.filter((m) => m.id !== mine.id), typing: false }));
    throw e;
  }
}

export function resetChat() {
  threads = {};
  emit();
}
