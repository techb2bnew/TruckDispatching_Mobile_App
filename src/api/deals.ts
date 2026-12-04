import { request } from './client';

/**
 * Deal assignment (server is the only source of truth for validation).
 * `id` is the broker session id, not the load id.
 *   PUT  /api/deals/:id/team    { truckId?, driverId?, coDriverId? } (null clears a field)
 *   POST /api/deals/:id/commit  (empty body) -> { dispatchSlug, tracking, ... }
 *   GET  /api/deals/:id         -> { team?, validation: { rows[], passed, total, canConfirm, blockers[] } }
 *   GET  /api/deals/:id/options -> { trucks[], drivers[] } each with selectable, heldBy, checks{}
 * Response field names inside rows/checks are not fully specified yet, so the parsers below are tolerant.
 */
export interface DealTeam { truckId?: string | null; driverId?: string | null; coDriverId?: string | null }

export type CheckStatus = 'pass' | 'warn' | 'fail' | 'pending';

export interface CheckRow { key: string; label: string; status: CheckStatus; ok: boolean; detail?: string }

export interface DealValidation { rows: CheckRow[]; passed: number; total: number; canConfirm: boolean; blockers: string[] }

export interface Deal { team: DealTeam; validation: DealValidation; committed: boolean; dispatchSlug?: string }

export interface OptionItem {
  id: string;
  name: string;
  sub: string;
  selectable: boolean;
  heldBy?: string;
  /** Server status label, e.g. AVAILABLE, ASSIGNED, ON LOAD. */
  tag?: string;
  checks: CheckRow[];
}

export interface DealOptions { trucks: OptionItem[]; drivers: OptionItem[] }

const obj = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
const str = (...v: unknown[]) => v.find((x): x is string => typeof x === 'string' && x.length > 0);
const num = (...v: unknown[]) => v.find((x): x is number => typeof x === 'number');
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const nice = (k: string) => k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase());

const statusOf = (v: unknown): CheckStatus => {
  if (typeof v === 'boolean') return v ? 'pass' : 'fail';
  const o = obj(v);
  const raw = (str(o?.status, o?.result, typeof v === 'string' ? v : undefined) ?? '').toLowerCase();
  if (raw === 'pass' || raw === 'ok' || raw === 'passed') return 'pass';
  if (raw === 'warn' || raw === 'warning') return 'warn';
  if (raw === 'pending') return 'pending';
  if (typeof o?.ok === 'boolean') return o.ok ? 'pass' : 'fail';
  return 'fail';
};

function toRow(v: unknown, i: number, key?: string): CheckRow {
  const o = obj(v);
  const k = key ?? str(o?.id, o?.key, o?.code) ?? `r${i}`;
  const status = statusOf(v);
  return {
    key: k,
    label: str(o?.label, o?.title, o?.name) ?? nice(k),
    status,
    ok: status === 'pass' || status === 'warn',
    detail: str(o?.message, o?.detail, o?.reason, o?.note),
  };
}

const rowsOf = (v: unknown): CheckRow[] =>
  Array.isArray(v) ? v.map((x, i) => toRow(x, i)) : Object.entries(obj(v) ?? {}).map(([k, x], i) => toRow(x, i, k));

export function parseValidation(raw: unknown): DealValidation {
  const o = obj(raw) ?? {};
  const rows = rowsOf(o.rows);
  return {
    rows,
    passed: num(o.passed) ?? rows.filter((r) => r.ok).length,
    total: num(o.total) ?? rows.length,
    canConfirm: o.canConfirm === true,
    blockers: arr(o.blockers).map((b) => (typeof b === 'string' ? b : str(obj(b)?.message, obj(b)?.label, obj(b)?.id) ?? '')).filter(Boolean),
  };
}

export function parseDeal(raw: unknown): Deal {
  const o = obj(raw) ?? {};
  const team = obj(o.team) ?? o;
  const id = (v: unknown) => (typeof v === 'string' ? v : str(obj(v)?.id));
  return {
    team: { truckId: id(team.truckId ?? team.truck) ?? null, driverId: id(team.driverId ?? team.driver) ?? null, coDriverId: id(team.coDriverId ?? team.coDriver) ?? null },
    validation: parseValidation(o.validation),
    committed: !!(o.stage === 'assigned' || obj(o.team)?.committedAt || o.committed || o.dispatchSlug || obj(o.dispatch)),
    dispatchSlug: str(o.dispatchSlug, obj(o.dispatch)?.slug),
  };
}

function toOption(x: unknown, kind: 'truck' | 'driver'): OptionItem | null {
  const o = obj(x);
  if (!o) return null;
  const base = obj(o[kind]) ?? o;
  const id = str(base.id, base[`${kind}Id`], o.id);
  if (!id) return null;
  const loc = obj(base.location);
  const hos = num(base.remainingHosMinutes);
  const sub = [
    str(base.type, base.equipmentType, base.model),
    num(base.capacityLbs, base.capacity) ? `${(num(base.capacityLbs, base.capacity) as number).toLocaleString()} lb` : undefined,
    hos !== undefined ? `HOS ${Math.floor(hos / 60)}h ${hos % 60}m` : undefined,
    [str(loc?.city), str(loc?.state)].filter(Boolean).join(', ') || undefined,
  ].filter(Boolean).join(' · ');
  const held = o.heldBy;
  return {
    id,
    name: str(base.name, base.unit, base.model, base.truckNumber) ?? id,
    tag: str(o.label),
    sub,
    selectable: o.selectable !== false,
    heldBy: typeof held === 'string' ? held : str(obj(held)?.loadId, obj(held)?.dispatchSlug),
    checks: rowsOf(o.checks),
  };
}

export function parseOptions(raw: unknown): DealOptions {
  const o = obj(raw) ?? {};
  const list = (k: 'truck' | 'driver') => arr(o[`${k}s`]).map((x) => toOption(x, k)).filter((x): x is OptionItem => !!x);
  return { trucks: list('truck'), drivers: list('driver') };
}

const enc = encodeURIComponent;
export const getDeal = (id: string) => request<unknown>('GET', `/api/deals/${enc(id)}`).then(parseDeal);
export const getDealOptions = (id: string) => request<unknown>('GET', `/api/deals/${enc(id)}/options`).then(parseOptions);
/** Send only the fields that change. null clears a field. */
export const setDealTeam = (id: string, team: DealTeam) => request<unknown>('PUT', `/api/deals/${enc(id)}/team`, { body: { ...team } });
/** 409 reasons: team-not-ready (details.blockers), team-incomplete, team-committed, deal-not-confirmed. */
export const commitDeal = (id: string) => request<Record<string, unknown>>('POST', `/api/deals/${enc(id)}/commit`, { body: {} })
  .then((r) => ({ dispatchSlug: str(r.dispatchSlug, obj(r.dispatch)?.slug) }));

/** Best valid truck + driver for the deal. `apply: true` also saves them as the team. recommendation is null when nothing passes (see reason). */
export const getRecommendation = (id: string, apply = false) =>
  request<Record<string, unknown>>('GET', `/api/deals/${enc(id)}/recommendation`, { query: apply ? { apply: true } : {} })
    .then((r) => ({ applied: r.applied === true, found: !!r.recommendation, reason: str(r.reason) }));
