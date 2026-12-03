import { request } from './client';

export type ShipmentStatus = 'BOOKED' | 'DRIVER_ASSIGNED' | 'PICKUP_CONFIRMED' | 'IN_TRANSIT' | 'DELIVERY_CONFIRMED' | 'POD_VERIFIED' | 'COMPLETED';

/** Order the student moves a shipment through. */
export const SHIPMENT_STEPS: { status: ShipmentStatus; label: string }[] = [
  { status: 'PICKUP_CONFIRMED', label: 'Pickup confirmed' },
  { status: 'IN_TRANSIT', label: 'In transit' },
  { status: 'DELIVERY_CONFIRMED', label: 'Delivery confirmed' },
  { status: 'POD_VERIFIED', label: 'POD verified' },
  { status: 'COMPLETED', label: 'Completed' },
];

export interface Shipment {
  slug: string;
  title: string;
  status?: string;
  loadId?: string;
  driverId?: string;
  route?: string;
  progressPct?: number;
}

export interface TrackingLog { id: string; text: string; ts?: number; kind?: string }

const obj = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
const str = (...v: unknown[]) => v.find((x): x is string => typeof x === 'string' && x.length > 0);
const num = (...v: unknown[]) => v.find((x): x is number => typeof x === 'number');
const list = (raw: unknown, ...keys: string[]): unknown[] => {
  if (Array.isArray(raw)) return raw;
  const o = obj(raw);
  for (const k of keys) if (Array.isArray(o?.[k])) return o[k] as unknown[];
  return [];
};

export const listTracking = () => request<Record<string, unknown>>('GET', '/api/tracking');
export const getTrackingState = (slug: string) =>
  request<Record<string, unknown>>('GET', `/api/tracking/${encodeURIComponent(slug)}/state`);
export const getTrackingLogs = (slug: string) =>
  request<Record<string, unknown>>('GET', `/api/tracking/${encodeURIComponent(slug)}/logs`);
/** Moves the load forward step by step up to `to`. Repeating a call is safe; it cannot move backwards. */
export const setShipmentStatus = (slug: string, to: ShipmentStatus, delayed?: boolean) =>
  request<Record<string, unknown>>('POST', `/api/tracking/${encodeURIComponent(slug)}/status`, { body: delayed === undefined ? { to } : { to, delayed } });

export function parseShipments(raw: unknown): Shipment[] {
  return list(raw, 'items', 'shipments', 'dispatches', 'tracking')
    .map((x): Shipment | null => {
      const o = obj(x);
      const slug = str(o?.slug, o?.dispatchSlug, o?.id);
      if (!o || !slug) return null;
      const state = obj(o.state) ?? obj(o.trackingState);
      const driver = obj(o.driver);
      const summary = obj(o.summary);
      return {
        slug,
        title: str(o.title, o.name, o.referenceId, o.route) ?? slug,
        status: str(summary?.status, obj(o.status)?.label, o.loadStatus, typeof o.status === 'string' ? o.status : undefined, state?.status, typeof o.trackingState === 'string' ? o.trackingState : undefined, o.phase),
        loadId: str(o.loadId),
        driverId: str(o.driverId, obj(o.assignment)?.driverId, driver?.id, driver?.driverId),
        route: str(obj(o.broker)?.name, o.route),
        progressPct: num(o.progressPct, o.progress, state?.progressPct, state?.progress),
      };
    })
    .filter((x): x is Shipment => !!x);
}

export function parseLogs(raw: unknown): TrackingLog[] {
  return list(raw, 'items', 'logs', 'events')
    .map((x, i): TrackingLog | null => {
      if (typeof x === 'string') return { id: `l${i}`, text: x };
      const o = obj(x);
      const text = str(o?.message, o?.text, o?.description, o?.event, o?.type);
      if (!o || !text) return null;
      const at = str(o.at, o.createdAt, o.timestamp, o.time);
      const ts = at ? Date.parse(at) : num(o.ts);
      return { id: str(o.id) ?? `l${i}`, text, ts: ts && !Number.isNaN(ts) ? ts : undefined, kind: str(o.kind, o.level, o.type) };
    })
    .filter((x): x is TrackingLog => !!x);
}

/** Status of a state object, if the server names it. */
export function stateStatus(raw: Record<string, unknown> | null): string | undefined {
  const s = obj(raw?.state) ?? raw ?? undefined;
  return str(s?.status, s?.phase, raw?.status);
}
