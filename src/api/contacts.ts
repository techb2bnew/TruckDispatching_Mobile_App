import { ApiError, request } from './client';
import type { NumberLookup } from './types';

/**
 * Looks up the broker or driver a dialed number belongs to.
 * Send the digits exactly as typed: the server drops a leading 1 and any extension.
 * Resolves to null when the number is not in service (404).
 */
export async function lookupNumber(phone: string): Promise<NumberLookup | null> {
  try {
    const r = await request<Record<string, unknown>>('GET', '/api/contacts/lookup', { query: { phone } });
    const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
    if (r.type === 'BROKER' && str(r.companyId)) {
      return { type: 'BROKER', companyId: str(r.companyId)!, name: str(r.name) ?? 'Broker', contactName: str(r.contactName) ?? null, phone: str(r.phone) ?? phone };
    }
    if (r.type === 'DRIVER' && str(r.driverId)) {
      return { type: 'DRIVER', driverId: str(r.driverId)!, name: str(r.name) ?? 'Driver', phone: str(r.phone) ?? phone, truckId: str(r.truckId) ?? null };
    }
    return null;
  } catch (e) {
    // Only the server's own "nobody has this number" answer. Any other 404 (for example a route that is not deployed) is a real error.
    if (e instanceof ApiError && e.status === 404 && (e.code === 'NUMBER_NOT_IN_SERVICE' || /not.?in.?service/i.test(e.message))) return null;
    if (e instanceof ApiError && e.status === 404) throw new ApiError(404, 'LOOKUP_UNAVAILABLE', 'Calling by number is not available right now. Please try again later.');
    throw e;
  }
}
