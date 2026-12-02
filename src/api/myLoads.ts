import { listBrokerSessions } from './broker';
import { getLoadCached } from './loads';
import type { ApiLoad, BrokerSession } from './types';

export interface MyLoad { session: BrokerSession; load?: ApiLoad; booked: boolean }

export const isBooked = (s: BrokerSession) => s.agreementConfirmed || !!s.confirmedAt;

/** The student's own loads: broker sessions being negotiated or already booked, with the load card data. */
export async function listMyLoads(): Promise<MyLoad[]> {
  const { items } = await listBrokerSessions();
  const loads = new Map<string, ApiLoad>();
  await Promise.all([...new Set(items.map((x) => x.loadId))].map((id) => getLoadCached(id).then((l) => loads.set(id, l)).catch(() => {})));
  return items.map((session) => ({ session, load: loads.get(session.loadId), booked: isBooked(session) }));
}
