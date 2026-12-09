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
/**
 * The shipment's lifecycle status (BOOKED, DRIVER_ASSIGNED, PICKUP_CONFIRMED, IN_TRANSIT, DELAYED, ...). It lives on the dispatch,
 * not in GET /tracking/:slug/state (that is the tracking engine's saved record: { data, context, updatedAt }).
 */
export const getShipmentStatus = async (slug: string): Promise<string | undefined> => {
  const d = await request<{ loadStatus?: string }>('GET', `/api/dispatches/${encodeURIComponent(slug)}`);
  return typeof d?.loadStatus === 'string' && d.loadStatus ? d.loadStatus : undefined;
};

/** Statuses that sit on a step without being one of SHIPMENT_STEPS. */
const STEP_ALIAS: Record<string, ShipmentStatus> = { DELIVERED_PENDING_POD: 'DELIVERY_CONFIRMED' };
/** Statuses that pause the trip at whatever step it had reached (the server keeps that step and resumes from it). */
export const HOLD_STATUSES = ['DELAYED', 'RECOVERY_REQUIRED'];

/** Index in SHIPMENT_STEPS of the step a status has reached: -1 before pickup (BOOKED, DRIVER_ASSIGNED), null for a hold status. */
export function stepIndexOf(status: string | undefined): number | null {
  if (!status) return -1;
  if (HOLD_STATUSES.includes(status)) return null;
  const s = STEP_ALIAS[status] ?? status;
  return SHIPMENT_STEPS.findIndex((x) => x.status === s);
}

// ---------------------------------------------------------------- the live shipment, as the web tracking screen shows it
/** One alert of the shipment (the web's Alerts tab): late, pickup risk, HOS, fuel, delay, broker update due, check call due... */
export interface TrackingAlert { id: string; level: 'critical' | 'high' | 'medium' | 'info'; title: string; text?: string }
/** What the student can do next (the web's one primary button). */
export interface NextAction { key: string; label: string; requiresAction: boolean; description?: string }

/**
 * GET /api/tracking/:slug/summary: the same engine and the same record the web tracking screen draws from, worked out on the
 * server at the time of the request. Only the parts the app shows are typed; everything is optional because a field can be null.
 */
export interface TrackingSummary {
  slug: string;
  status: string;               // EN_ROUTE_PICKUP | ARRIVED_PICKUP | LOADING | IN_TRANSIT | ARRIVED_DELIVERY | DELIVERED
  statusLabel: string;
  segmentLabel?: string;
  completed: boolean;
  tripProgressPct?: number;
  miles?: { completed?: number; remaining?: number; total?: number; toPickup?: number };
  eta?: { delivery?: string; pickup?: string | null; original?: string; updated?: string; minutesAdded?: number; pickupLate?: boolean };
  health?: { state?: 'ON_TRACK' | 'AT_RISK' | 'DELAYED' | 'LATE'; reason?: string; explanation?: string };
  location?: { text?: string; nextCheckpoint?: { label?: string; miles?: number } | null };
  stalled?: { kind?: string; reason?: string; minutes?: number } | null;
  delay?: { reason?: string; minutes?: number; active?: boolean; originalEta?: string; updatedEta?: string } | null;
  nextAction?: NextAction;
  canComplete?: boolean;
  tasks?: { id: string; label: string; done: boolean }[];
  hos?: { left?: number; state?: string; message?: string } | null;
  telemetry?: { speed?: { currentMph?: number }; fuel?: { pct?: number; rangeMiles?: number; stopRequired?: boolean } } | null;
  alerts?: TrackingAlert[];
  alertCount?: number;
  lastUpdate?: { text: string; at?: number; ago?: string; delay?: boolean } | null;
  result?: { score?: number; stars?: number; feedback?: string[] } | null;
}

export const getTrackingSummary = (slug: string) =>
  request<TrackingSummary>('GET', `/api/tracking/${encodeURIComponent(slug)}/summary`);

/** The steps the web screen's buttons do (POST /api/tracking/:slug/actions). 409 = not possible at this point of the trip. */
export type TrackingActionKey = 'arrive-pickup' | 'picked-up' | 'arrive-delivery' | 'pod' | 'broker-update' | 'complete';
export const trackingAction = (slug: string, action: TrackingActionKey) =>
  request<{ summary?: TrackingSummary }>('POST', `/api/tracking/${encodeURIComponent(slug)}/actions`, { body: { action } });

/** The web's "Shipment stages" stepper, and which step a status stands on (all done once the shipment is completed). */
export const TRACKING_STAGES = [
  'Assigned', 'Driver confirmed', 'Ready for pickup', 'En route to pickup', 'Arrived at pickup',
  'Loading', 'Picked up', 'In transit', 'Arrived at delivery', 'Completed',
];
const STAGE_OF: Record<string, number> = { EN_ROUTE_PICKUP: 3, ARRIVED_PICKUP: 4, LOADING: 5, IN_TRANSIT: 7, ARRIVED_DELIVERY: 8, DELIVERED: 9 };
export const stageIndexOf = (s: Pick<TrackingSummary, 'status' | 'completed'>) => (s.completed ? TRACKING_STAGES.length : STAGE_OF[s.status] ?? 3);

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
