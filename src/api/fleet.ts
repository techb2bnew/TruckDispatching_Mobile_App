import { request } from './client';

/** A truck from GET /api/fleet/trucks. Field names are not in the spec, so parseTruck reads the common ones. */
export interface TruckView {
  id: string;
  label: string;
  type?: string;
  model?: string;
  lengthFt?: number;
  capacityLbs?: number;
  location?: string;
  availability?: string;
  driverId?: string;
}

const obj = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
const str = (...v: unknown[]) => v.find((x): x is string => typeof x === 'string' && x.length > 0);
const num = (...v: unknown[]) => v.find((x): x is number => typeof x === 'number');

export const getTrucks = () => request<Record<string, unknown>>('GET', '/api/fleet/trucks', { query: { limit: 100 } });

export function parseTrucks(raw: Record<string, unknown>): TruckView[] {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw.items) ? raw.items : Array.isArray(raw.trucks) ? raw.trucks : [];
  return list
    .map((x): TruckView | null => {
      const o = obj(x);
      const id = str(o?.id, o?.truckId);
      if (!o || !id) return null;
      const loc = obj(o.location);
      return {
        id,
        label: str(o.name, o.label, o.unit, o.number) ?? id,
        model: str(o.model, o.make),
        lengthFt: num(o.lengthFt, o.length, o.trailerLengthFt),
        type: str(o.type, o.truckType, o.equipmentType, o.equipment),
        capacityLbs: num(o.capacityLbs, o.capacity, o.maxWeightLbs, o.maxWeight, o.payloadLbs),
        location: [str(loc?.city), str(loc?.state)].filter(Boolean).join(', ') || str(o.location, o.locationId),
        availability: str(o.availability, o.status),
        driverId: str(o.driverId, o.assignedDriverId),
      };
    })
    .filter((x): x is TruckView => !!x);
}
