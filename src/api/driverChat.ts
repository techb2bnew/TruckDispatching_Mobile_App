import { request } from './client';
import { parseTopics, type Topics } from './topics';

/** Where a driver conversation lives: a load + driver pair (before dispatch) or a dispatch slug (tracking). */
export type DriverChatKey = { loadId: string; driverId: string } | { dispatchSlug: string };

/** `alert`: the driver reported something that changes the trip (a delay, a new ETA, a breakdown, a stop: kind INCIDENT). */
export interface DriverMessage { id: string; from: 'me' | 'driver'; body: string; ts: number; alert?: boolean }

export interface DriverConversation {
  messages: DriverMessage[];
  /** Backend says the driver accepted and can be assigned (the five points are covered). */
  canAssign: boolean;
  /** What the driver decided about the offer. */
  decision: 'accepted' | 'rejected' | null;
  topics: Topics;
}

const obj = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;

/** Conversation history (replaces the legacy driver-briefing API, which keeps no history). */
export const getDriverChat = (key: DriverChatKey) =>
  request<Record<string, unknown>>('GET', '/api/driver-chat', { query: { ...key } });

/** One student message. The driver's AI reply is stored on the server: read it with getDriverChat. */
export const sendDriverChat = (body: { loadId: string; driverId: string; truckId?: string; text: string }) =>
  request<Record<string, unknown>>('POST', '/api/driver-chat/messages', { body });

/** Tracking chat message, by dispatch. */
export const sendDispatchChat = (body: { dispatchSlug: string; text: string }) =>
  request<Record<string, unknown>>('POST', '/api/driver-chat/messages', { body });

/**
 * GET /api/driver-chat answers { conversations[], topics{ [driverId]: TopicCoverage }, messages[] }.
 * Every line has sender DRIVER | DISPATCHER (the student is the dispatcher) and a createdAt time.
 * Pass `driverId` to pick that driver's conversation and checklist (a team has two drivers).
 */
export function parseDriverChat(raw: Record<string, unknown>, driverId?: string): DriverConversation {
  const convs = (Array.isArray(raw.conversations) ? raw.conversations : []).map(obj).filter((x): x is Record<string, unknown> => !!x);
  const conv = convs.find((c) => !driverId || c.driverId === driverId) ?? convs[0] ?? {};
  const list = (Array.isArray(raw.messages) ? raw.messages : []).map(obj).filter((x): x is Record<string, unknown> => !!x);
  const byDriver = obj(raw.topics);
  const topicRaw = (driverId && byDriver?.[driverId]) ?? (byDriver && !Array.isArray(byDriver.checklist) ? Object.values(byDriver)[0] : byDriver);
  const outcome = typeof conv.outcome === 'string' ? conv.outcome.toLowerCase() : '';
  const canAssign = conv.canAssign === true;
  return {
    messages: list
      .filter((m) => !driverId || !m.driverId || m.driverId === driverId)
      .map((m, i) => ({
        id: typeof m.id === 'string' ? m.id : `m${i}`,
        from: m.sender === 'DISPATCHER' ? ('me' as const) : ('driver' as const),
        body: typeof m.body === 'string' ? m.body : '',
        ts: Date.parse(String(m.createdAt)) || 0,
        alert: m.kind === 'INCIDENT',
      }))
      .filter((m) => m.body),
    canAssign,
    decision: /reject|declin|refus/.test(outcome) ? 'rejected' : canAssign || /accept|assign/.test(outcome) ? 'accepted' : null,
    topics: parseTopics(topicRaw),
  };
}
